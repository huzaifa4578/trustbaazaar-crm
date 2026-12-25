<?php
/**
 * Trustbaazaar Journey Connector. Capture first, safe recipient routing,
 * persistent idempotency, signed processing pulse. Does not write orders
 * except an explicitly selected opt-in field. No customer send from WP.
 */
defined('ABSPATH') || exit;
function tbj_table(){ global $wpdb; return $wpdb->prefix.'tbcrm_journey'; }
function tbj_assign_table(){global $wpdb;return $wpdb->prefix.'tbcrm_support_assignments';}
function tbj_install(){
    if(get_option('tbj_schema_v1')==='1')return;
    global $wpdb;
    require_once ABSPATH.'wp-admin/includes/upgrade.php';
    $collate=$wpdb->get_charset_collate(); $table=tbj_table(); $assigned=tbj_assign_table();
    dbDelta("CREATE TABLE $table (
      event_key char(64) NOT NULL,
      kind varchar(40) NOT NULL,
      entity_id bigint unsigned NOT NULL DEFAULT 0,
      payload longtext NOT NULL,
      state varchar(30) NOT NULL DEFAULT 'pending',
      due_at datetime NOT NULL,
      created_at datetime NOT NULL,
      updated_at datetime NOT NULL,
      notice varchar(190) NOT NULL DEFAULT '',
      PRIMARY KEY  (event_key),
      KEY due (state,due_at),
      KEY entity (entity_id,kind),
      KEY updated (updated_at)
    ) $collate;");
    dbDelta("CREATE TABLE $assigned (
      conversation_id char(36) NOT NULL,
      member_id char(36) NOT NULL,
      account_id char(36) NOT NULL,
      updated_at datetime NOT NULL,
      PRIMARY KEY  (conversation_id),
      KEY member_scope (account_id,member_id)
    ) $collate;");
    if($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s',$wpdb->esc_like($table)))===$table &&
       $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s',$wpdb->esc_like($assigned)))===$assigned)update_option('tbj_schema_v1','1',false);
}
add_action('init','tbj_install',30);
function tbj_text($v,$n=190){return is_scalar($v)?(function_exists('mb_substr')?mb_substr(sanitize_text_field((string)$v),0,$n):substr(sanitize_text_field((string)$v),0,$n)):'';}
function tbj_phone($phone,$country='IN'){return function_exists('tbcrm_order_followup_phone')?tbcrm_order_followup_phone($phone,$country):'';}
function tbj_reseller($id){
    global $wpdb;
    if(!$id)return null;
    return $wpdb->get_row($wpdb->prepare("SELECT id,user_id,display_name,status FROM {$wpdb->prefix}mp_resellers WHERE id=%d",$id),ARRAY_A);
}
function tbj_user_reseller($uid){global $wpdb;return $uid?(int)$wpdb->get_var($wpdb->prepare("SELECT id FROM {$wpdb->prefix}mp_resellers WHERE user_id=%d",$uid)):0;}
function tbj_reseller_end_number($phone){
    global $wpdb;
    if(!$phone)return true;
    // The verified marketplace records hold the end customer's number
    // separately. Compare normalized values, never expose them to CRM.
    $digits=preg_replace('/\D/','',$phone);
    if(!$digits)return true;
    $table=$wpdb->prefix.'wc_orders_meta';
    $candidates=array($digits);
    if(strlen($digits)===12&&substr($digits,0,2)==='91')$candidates[]=substr($digits,2);
    foreach($candidates as $n){
        // MySQL 8/MariaDB REGEXP_REPLACE supports formatted phone values.
        $found=$wpdb->get_var($wpdb->prepare("SELECT 1 FROM $table WHERE meta_key='_advmp_customer_phone' AND REGEXP_REPLACE(meta_value,'[^0-9]','')=%s LIMIT 1",$n));
        if($wpdb->last_error)return true;
        if($found)return true;
    }
    return false;
}
function tbj_recipient($order){
    $channel=(string)$order->get_meta('_advmp_channel',true);$rid=(int)$order->get_meta('_advmp_reseller_id',true);
    $customer=tbj_text($order->get_meta('_advmp_customer_name',true));
    $unknown=array('route'=>'blocked','name'=>'','phone'=>'','consent'=>false,'customerName'=>$customer);
    // Fail closed when the marketplace's authoritative classification is not yet stamped.
    if($channel==='reseller_store'||$rid>0||$order->get_meta('_advmp_customer_phone',true)!==''){
        if($channel!=='reseller_store'||!$rid)return $unknown;
        $row=tbj_reseller($rid);
        if(!$row||(int)$row['user_id']!==(int)$order->get_customer_id())return $unknown;
        $phone=tbj_phone(get_user_meta((int)$row['user_id'],'billing_phone',true),'IN');
        $end=tbj_phone($order->get_meta('_advmp_customer_phone',true),'IN');
        $endShip=tbj_phone(is_callable(array($order,'get_shipping_phone'))?$order->get_shipping_phone():'','IN');
        if(!$phone||($end&&$phone===$end)||($endShip&&$phone===$endShip)||tbj_reseller_end_number($phone))return $unknown;
        return array('route'=>'reseller','name'=>tbj_text($row['display_name']?:$order->get_billing_first_name()),'phone'=>$phone,
            'consent'=>get_user_meta((int)$row['user_id'],'_tbj_reseller_whatsapp_optin',true)==='yes','customerName'=>$customer);
    }
    if($channel!=='marketplace'||$rid!==0)return $unknown;
    $phone=tbj_phone($order->get_billing_phone(),$order->get_billing_country());
    if(!$phone||tbj_reseller_end_number($phone))return $unknown;
    return array('route'=>'customer','name'=>tbj_text(trim($order->get_billing_first_name().' '.$order->get_billing_last_name())),
        'phone'=>$phone,'consent'=>$order->get_meta('_tbcrm_opt_in',true)==='yes','customerName'=>'');
}
function tbj_queue($kind,$entity,$suffix='',$delay=0,$payload=array()){
    global $wpdb;
    if(get_option('tbj_schema_v1')!=='1')return;
    $now=gmdate('Y-m-d H:i:s');$key=hash('sha256',$kind.':'.$entity.':'.$suffix);
    $wpdb->query($wpdb->prepare("INSERT IGNORE INTO ".tbj_table()." (event_key,kind,entity_id,payload,state,due_at,created_at,updated_at) VALUES (%s,%s,%d,%s,'pending',%s,%s,%s)",
        $key,$kind,$entity,wp_json_encode($payload),gmdate('Y-m-d H:i:s',time()+$delay),$now,$now));
}
function tbj_order_capture($id){
    if(!is_numeric($id))return;
    tbj_queue('order_placed',(int)$id,'',45);
    tbj_queue('payment_pending',(int)$id,'',3600);
}
add_action('woocommerce_checkout_order_created',function($order){if(is_a($order,'WC_Order'))tbj_order_capture($order->get_id());},50);
add_action('woocommerce_store_api_checkout_order_processed',function($order){if(is_a($order,'WC_Order'))tbj_order_capture($order->get_id());},50);
add_action('advmp_reseller_order_placed',function($id){tbj_order_capture($id);},50);
add_action('woocommerce_order_status_changed',function($id,$from,$to,$order){
    if(!is_a($order,'WC_Order')||$order->get_type()!=='shop_order')return;
    if(in_array($to,array('processing','completed'),true))tbj_queue('order_confirmed',$id,'',60);
    if($to==='failed')tbj_queue('payment_failed',$id,'',60);
    if($to==='cancelled')tbj_queue('order_cancelled',$id,'',60);
    if($to==='refunded')tbj_queue('order_refunded',$id,'',60);
},50,4);
add_action('woocommerce_payment_complete',function($id){tbj_queue('order_confirmed',$id,'',60);},50);
add_action('advmp_vendor_dispatched',function($id,$vendor,$tracking){
    // The plugin persists dispatch per vendor; event is independently idempotent.
    tbj_queue('order_shipped',(int)$id,(string)absint($vendor),30,array('vendor'=>absint($vendor)));
},50,3);
add_action('advmp_order_delivered',function($id){tbj_queue('order_delivered',(int)$id,'',30);},50);
add_action('advmp_inquiry_received',function($id){tbj_queue('inquiry',(int)$id,'',30);},50);
function tbj_cart_capture(){
    if(get_option('tbj_schema_v1')!=='1')return;
    $uid=get_current_user_id();
    if(!$uid||tbj_user_reseller($uid)||!function_exists('WC')||!WC()->cart)return;
    $count=WC()->cart->get_cart_contents_count();if(!$count)return;
    // No cookie scraping, IP identification or guessed phone numbers.
    $phone=tbj_phone(get_user_meta($uid,'billing_phone',true),get_user_meta($uid,'billing_country',true)?:'IN');
    if(!$phone||tbj_reseller_end_number($phone))return;
    $key=hash('sha256','cart:'.$uid.':'.gmdate('Y-m-d'));
    // Deduplicate add-to-cart activity per user/day, update recovery time
    // on subsequent changes while it remains pending. Normal order
    // completion is rechecked server-side before any abandoned-cart send.
    global $wpdb;$now=gmdate('Y-m-d H:i:s');
    $payload=wp_json_encode(array('qty'=>(int)$count,'last'=>$now));
    $wpdb->query($wpdb->prepare("INSERT INTO ".tbj_table()." (event_key,kind,entity_id,payload,state,due_at,created_at,updated_at) VALUES (%s,'cart_added',%d,%s,'pending',%s,%s,%s) ON DUPLICATE KEY UPDATE payload=IF(state='pending',VALUES(payload),payload),updated_at=IF(state='pending',VALUES(updated_at),updated_at)",
       $key,$uid,$payload,$now,$now,$now));
    tbj_queue('cart_abandoned',$uid,gmdate('Y-m-d'),7200,array('qty'=>(int)$count,'last'=>$now));
    $wpdb->query($wpdb->prepare("UPDATE ".tbj_table()." SET due_at=%s,payload=%s,updated_at=%s WHERE event_key=%s AND state='pending'",
       gmdate('Y-m-d H:i:s',time()+7200),$payload,$now,hash('sha256','cart_abandoned:'.$uid.':'.gmdate('Y-m-d'))));
}
add_action('woocommerce_add_to_cart','tbj_cart_capture',90);
add_action('woocommerce_cart_item_removed',function($key,$cart){
    if(!$cart->is_empty())return;
    global $wpdb;$uid=get_current_user_id();
    if($uid)$wpdb->query($wpdb->prepare("UPDATE ".tbj_table()." SET state='skipped',notice='Cart emptied' WHERE kind='cart_abandoned' AND entity_id=%d AND state='pending'",$uid));
},90,2);
// Explicit, separate optional consent, without changing required checkout fields.
add_action('woocommerce_after_checkout_billing_form',function(){
    echo '<p class="form-row"><label><input type="checkbox" name="tbj_whatsapp_optin" value="1"> Receive order updates from Trustbaazaar on WhatsApp (optional).</label></p>';
    echo '<p class="form-row"><label><input type="checkbox" name="tbj_cart_optin" value="1"> Send me WhatsApp reminders about an unfinished shopping cart (optional).</label></p>';
});
add_action('woocommerce_checkout_update_order_review',function($data){
    if(is_user_logged_in()||!function_exists('WC')||!WC()->session||!WC()->cart||WC()->cart->is_empty())return;
    parse_str((string)$data,$fields);
    if(($fields['tbj_cart_optin']??'')!=='1')return;
    $phone=tbj_phone($fields['billing_phone']??'',$fields['billing_country']??'IN');
    if(!$phone||tbj_reseller_end_number($phone))return;
    $session=hash('sha256',(string)WC()->session->get_customer_id());
    tbj_queue('guest_cart',0,$session,120,array('phone'=>$phone,'country'=>$fields['billing_country']??'IN','name'=>tbj_text(($fields['billing_first_name']??'').' '.($fields['billing_last_name']??''))));
},90);
add_action('woocommerce_checkout_create_order',function($order,$data){
    if(!is_a($order,'WC_Order'))return;
    if(isset($_POST['tbj_whatsapp_optin'])&&$_POST['tbj_whatsapp_optin']==='1')$order->update_meta_data('_tbcrm_opt_in','yes');
    $uid=get_current_user_id();
    if($uid&&isset($_POST['tbj_cart_optin'])&&$_POST['tbj_cart_optin']==='1')update_user_meta($uid,'_tbj_cart_whatsapp_optin','yes');
},50,2);
add_action('woocommerce_checkout_order_created',function($order){
    if(!is_a($order,'WC_Order'))return;
    global $wpdb;$uid=$order->get_customer_id();
    if($uid)$wpdb->query($wpdb->prepare("UPDATE ".tbj_table()." SET state='skipped',notice='Checkout created an order' WHERE entity_id=%d AND kind='cart_abandoned' AND state='pending'",$uid));
    if(function_exists('WC')&&WC()->session){
       $key=hash('sha256','guest_cart:0:'.hash('sha256',(string)WC()->session->get_customer_id()));
       $wpdb->query($wpdb->prepare("UPDATE ".tbj_table()." SET state='skipped',notice='Checkout created an order' WHERE event_key=%s AND state='pending'",$key));
    }
},90);

// The legacy bridge currently has sends disabled. Keep that old sender
// disabled while this connector owns automation, including queued actions.
add_filter('option_tbcrm_bridge_settings_v1',function($s){
    if(!is_array($s))return $s;
    $s['messages']=0;$s['auto_confirm']=0;
    return $s;
},99);

function tbj_auth($r){
    if(!function_exists('tbcrm_order_followup_auth'))return new WP_Error('tbj_unavailable','Unavailable',array('status'=>503));
    return tbcrm_order_followup_auth($r);
}
function tbj_response($body,$status=200){$r=new WP_REST_Response($body,$status);$r->header('Cache-Control','private, no-store');return $r;}
function tbj_event_snapshot($row){
    $kind=$row['kind'];$id=(int)$row['entity_id'];$payload=json_decode($row['payload'],true)?:array();
    $base=array('key'=>$row['event_key'],'kind'=>$kind,'entityId'=>$id,'state'=>$row['state'],'createdAt'=>$row['created_at'].'Z','notice'=>$row['notice'],
        'route'=>'blocked','name'=>'','phone'=>'','consent'=>false,'customerName'=>'','number'=>'','status'=>'','tracking'=>'','courier'=>'','detail'=>'','actionable'=>true);
    if(in_array($kind,array('cart_added','cart_abandoned'),true)){
        $user=get_userdata($id);if(!$user||tbj_user_reseller($id))return $base;
        $phone=tbj_phone(get_user_meta($id,'billing_phone',true),get_user_meta($id,'billing_country',true)?:'IN');
        if(!$phone||tbj_reseller_end_number($phone))return $base;
        $base['route']='customer';$base['phone']=$phone;$base['name']=tbj_text($user->display_name);
        $base['consent']=get_user_meta($id,'_tbj_cart_whatsapp_optin',true)==='yes';$base['detail']=(string)absint($payload['qty']??0).' items in cart';
        if($kind==='cart_abandoned'&&function_exists('wc_get_orders')){
            $orders=wc_get_orders(array('customer_id'=>$id,'limit'=>1,'date_created'=>'>'.strtotime($row['created_at'].' UTC'),'return'=>'ids'));
            if($orders)$base['actionable']=false;
        }
        return $base;
    }
    if($kind==='guest_cart'){
        $phone=tbj_phone($payload['phone']??'',$payload['country']??'IN');
        if(!$phone||tbj_reseller_end_number($phone))return $base;
        $base['route']='customer';$base['name']=tbj_text($payload['name']??'');$base['phone']=$phone;$base['detail']='Checkout contact shared with permission; manual review only.';
        return $base;
    }
    if($kind==='inquiry'){
        if(get_post_type($id)!=='advmp_inquiry')return $base;
        $phone=tbj_phone(get_post_meta($id,'_inq_phone',true),'IN');
        if(!$phone||tbj_reseller_end_number($phone))return $base;
        $base['route']='inquiry';$base['name']=tbj_text(get_post_meta($id,'_inq_name',true));$base['phone']=$phone;
        $base['detail']=tbj_text(get_post_meta($id,'_inq_product',true).' — '.get_post_meta($id,'_inq_details',true),600);
        return $base; // inquiries are manual follow-up, not automatic outbound consent
    }
    $order=function_exists('wc_get_order')?wc_get_order($id):null;
    if(!is_a($order,'WC_Order')||$order->get_type()!=='shop_order'||$order->get_status()==='trash')return $base;
    $recipient=tbj_recipient($order);$base=array_merge($base,$recipient);
    $base['number']=tbj_text($order->get_order_number());$base['status']=$order->get_status();
    $base['detail']=tbj_text(implode(', ',array_map(static fn($item)=>$item->get_name(),array_values($order->get_items()))),400);
    if($kind==='order_confirmed')$base['actionable']=$order->is_paid()||($order->get_payment_method()==='cod'&&$order->has_status('processing'));
    if($kind==='payment_pending'||$kind==='payment_failed')$base['actionable']=!$order->is_paid()&&$order->get_payment_method()!=='cod'&&$order->has_status(array('pending','on-hold','failed'));
    if($kind==='order_cancelled')$base['actionable']=$order->has_status('cancelled');
    if($kind==='order_refunded')$base['actionable']=$order->has_status('refunded');
    if($kind==='order_delivered')$base['actionable']=class_exists('AdvancedMarketplace\Order\DeliveryProof')&&\AdvancedMarketplace\Order\DeliveryProof::is_delivered($order);
    if($kind==='order_shipped'){
       $vendor=absint($payload['vendor']??0);$d=$order->get_meta('_advmp_dispatched_'.$vendor,true);
       $base['tracking']=tbj_text(is_array($d)?($d['tracking']??''):'');$base['courier']=tbj_text(is_array($d)?($d['courier']??''):'');
       $base['actionable']=is_array($d)&&!$order->has_status(array('cancelled','refunded','failed'));
    }
    return $base;
}
add_action('rest_api_init',function(){
    $p='tbcrm-followup/v1';
    register_rest_route($p,'/journey/events',array('methods'=>'GET','permission_callback'=>'tbj_auth','callback'=>function($r){
        global $wpdb;$table=tbj_table();$mode=$r->get_param('mode');
        if($mode==='pending')$rows=$wpdb->get_results("SELECT * FROM $table WHERE state='pending' AND due_at<=UTC_TIMESTAMP() ORDER BY due_at LIMIT 12",ARRAY_A);
        else $rows=$wpdb->get_results("SELECT * FROM $table ORDER BY created_at DESC LIMIT 100",ARRAY_A);
        if($wpdb->last_error)return new WP_Error('tbj_db','Unavailable',array('status'=>503));
        return tbj_response(array('events'=>array_map('tbj_event_snapshot',$rows?:array()),'sendEnabled'=>get_option('tbj_auto_whatsapp','no')==='yes'));
    }));
    register_rest_route($p,'/journey/claim',array('methods'=>'POST','permission_callback'=>'tbj_auth','callback'=>function($r){
        global $wpdb;$key=(string)$r->get_param('key');if(!preg_match('/^[a-f0-9]{64}$/D',$key))return tbj_response(array('error'=>'Invalid key'),400);
        $n=$wpdb->query($wpdb->prepare("UPDATE ".tbj_table()." SET state='processing',updated_at=UTC_TIMESTAMP() WHERE event_key=%s AND state='pending' AND due_at<=UTC_TIMESTAMP()",$key));
        if($n!==1)return tbj_response(array('claimed'=>false));
        $row=$wpdb->get_row($wpdb->prepare("SELECT * FROM ".tbj_table()." WHERE event_key=%s",$key),ARRAY_A);
        return tbj_response(array('claimed'=>true,'event'=>tbj_event_snapshot($row),'sendEnabled'=>get_option('tbj_auto_whatsapp','no')==='yes'));
    }));
    register_rest_route($p,'/journey/receipt',array('methods'=>'POST','permission_callback'=>'tbj_auth','callback'=>function($r){
        global $wpdb;$key=(string)$r->get_param('key');$state=(string)$r->get_param('state');
        if(!preg_match('/^[a-f0-9]{64}$/D',$key)||!in_array($state,array('synced','sent','held','skipped','failed','unknown'),true))return tbj_response(array('error'=>'Invalid receipt'),400);
        $n=$wpdb->query($wpdb->prepare("UPDATE ".tbj_table()." SET state=%s,notice=%s,updated_at=UTC_TIMESTAMP() WHERE event_key=%s AND state='processing'",$state,tbj_text($r->get_param('notice')),$key));
        return tbj_response(array('ok'=>$n===1));
    }));
    register_rest_route($p,'/journey/recipient/(?P<id>[1-9][0-9]{0,15})',array('methods'=>'GET','permission_callback'=>'tbj_auth','callback'=>function($r){
        $order=wc_get_order(absint($r->get_param('id')));
        return is_a($order,'WC_Order')&&$order->get_type()==='shop_order'?tbj_response(tbj_recipient($order)):tbj_response(array('error'=>'Order unavailable'),404);
    }));
    register_rest_route($p,'/journey/phone-check',array('methods'=>'POST','permission_callback'=>'tbj_auth','callback'=>function($r){
        $phone=tbj_phone($r->get_param('phone'),'IN');return tbj_response(array('allowed'=>!!$phone&&!tbj_reseller_end_number($phone)));
    }));
    register_rest_route($p,'/journey/assignments',array('methods'=>array('GET','POST'),'permission_callback'=>'tbj_auth','callback'=>function($r){
        global $wpdb;$table=tbj_assign_table();$account=(string)$r->get_param('accountId');$member=(string)$r->get_param('memberId');$conv=(string)$r->get_param('conversationId');
        $uuid=static fn($v)=>is_string($v)&&preg_match('/^[a-f0-9-]{36}$/Di',$v);
        if(!$uuid($account))return tbj_response(array('error'=>'Invalid scope'),400);
        if($r->get_method()==='POST'){
            if(!$uuid($conv)||($member!==''&&!$uuid($member)))return tbj_response(array('error'=>'Invalid assignment'),400);
            if($member==='')$n=$wpdb->delete($table,array('conversation_id'=>$conv,'account_id'=>$account));
            else $n=$wpdb->replace($table,array('conversation_id'=>$conv,'member_id'=>$member,'account_id'=>$account,'updated_at'=>gmdate('Y-m-d H:i:s')));
            return tbj_response(array('ok'=>$n!==false));
        }
        if($conv&&$uuid($conv))$rows=$wpdb->get_results($wpdb->prepare("SELECT conversation_id,member_id FROM $table WHERE account_id=%s AND conversation_id=%s",$account,$conv),ARRAY_A);
        elseif($member&&$uuid($member))$rows=$wpdb->get_results($wpdb->prepare("SELECT conversation_id,member_id FROM $table WHERE account_id=%s AND member_id=%s ORDER BY updated_at DESC LIMIT 100",$account,$member),ARRAY_A);
        else return tbj_response(array('error'=>'Invalid scope'),400);
        return tbj_response(array('assignments'=>$rows?:array()));
    }));
});
add_filter('cron_schedules',function($s){$s['tbj_every_five']=array('interval'=>300,'display'=>'Trustbaazaar CRM every five minutes');return $s;});
add_action('init',function(){if(!wp_next_scheduled('tbj_pulse'))wp_schedule_event(time()+60,'tbj_every_five','tbj_pulse');},40);
add_action('tbj_pulse',function(){
    global $wpdb;
    // No automatic retry of a possibly accepted message. A crashed claim
    // remains visible for manual review rather than sending twice.
    $wpdb->query("UPDATE ".tbj_table()." SET state='unknown',notice='Processing interrupted — review before retry' WHERE state='processing' AND updated_at<UTC_TIMESTAMP()-INTERVAL 15 MINUTE");
    $wpdb->query("DELETE FROM ".tbj_table()." WHERE created_at<UTC_TIMESTAMP()-INTERVAL 90 DAY AND state IN ('synced','skipped','sent','held','failed')");
    $key=get_option('tbcrm_order_followup_hash_v1','');if(!is_string($key)||!preg_match('/^[a-f0-9]{64}$/D',$key))return;
    $ts=(string)time();$sig=hash_hmac('sha256','tbj-pulse-v1:'.$ts,$key);
    wp_safe_remote_post('https://crm.trustbaazaar.in/api/website-automation/tick',array('timeout'=>25,'redirection'=>0,'sslverify'=>true,'headers'=>array('X-TBJ-Timestamp'=>$ts,'X-TBJ-Signature'=>$sig),'body'=>''));
});
add_action('admin_menu',function(){add_submenu_page('woocommerce','CRM Journey','CRM Journey','manage_woocommerce','tbj-journey',function(){
    if(!current_user_can('manage_woocommerce'))return;
    // Outbound switch intentionally requires an explicit admin action; enabling
    // it may incur Meta charges. Contact sync operates independently.
    if(isset($_POST['tbj_mode'])){check_admin_referer('tbj_settings');update_option('tbj_auto_whatsapp',$_POST['tbj_mode']==='enable'?'yes':'no',false);}
    echo '<div class="wrap"><h1>Trustbaazaar CRM Journey</h1><p>Events and contacts sync automatically. Outbound WhatsApp uses verified recipients, consent, and approved templates. Messages may incur Meta charges. Never routes a reseller order to its end customer.</p><p>Outbound: <strong>'.(get_option('tbj_auto_whatsapp','no')==='yes'?'Enabled':'Paused (capture and sync only)').'</strong></p><form method="post">';
    wp_nonce_field('tbj_settings');echo '<button class="button button-primary" name="tbj_mode" value="enable">Enable approved automatic WhatsApp</button> <button class="button" name="tbj_mode" value="pause">Pause outbound</button></form><p><a href="https://crm.trustbaazaar.in/website-orders?journey=1">Open CRM journey dashboard</a></p></div>';
});});

function tbj_profile_optins($user){
    if(!is_a($user,'WP_User')||!current_user_can('edit_user',$user->ID))return;
    echo '<h2>Trustbaazaar WhatsApp preferences</h2><p>Enable only with verified consent from this account holder. Reseller updates go to the reseller account phone, never the delivery customer.</p><table class="form-table">';
    foreach(array('_tbj_reseller_whatsapp_optin'=>'Reseller order updates','_tbj_cart_whatsapp_optin'=>'Cart reminders') as $key=>$label){
        echo '<tr><th>'.esc_html($label).'</th><td><label><input type="checkbox" name="'.esc_attr($key).'" value="yes" '.checked(get_user_meta($user->ID,$key,true),'yes',false).'> Consent recorded</label></td></tr>';
    }
    wp_nonce_field('tbj_profile_preference','tbj_profile_nonce');echo '</table>';
}
add_action('show_user_profile','tbj_profile_optins');
add_action('edit_user_profile','tbj_profile_optins');
function tbj_save_profile_optins($uid){
    if(!current_user_can('edit_user',$uid)||!isset($_POST['tbj_profile_nonce'])||!wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['tbj_profile_nonce'])),'tbj_profile_preference'))return;
    foreach(array('_tbj_reseller_whatsapp_optin','_tbj_cart_whatsapp_optin') as $key)update_user_meta($uid,$key,isset($_POST[$key])&&$_POST[$key]==='yes'?'yes':'no');
}
add_action('personal_options_update','tbj_save_profile_optins');
add_action('edit_user_profile_update','tbj_save_profile_optins');
