<?php
/**
 * Trustbaazaar CRM: read-only WooCommerce order follow-up connector.
 * Install as an everywhere PHP snippet (omit this opening PHP tag).
 * It does not change existing Bridge settings, orders, or send messages.
 */
defined('ABSPATH') || exit;

add_action('admin_menu', function () {
    add_submenu_page('woocommerce', 'CRM Order Follow-up', 'CRM Order Follow-up',
        'manage_options', 'tbcrm-order-followup', 'tbcrm_order_followup_settings');
});
function tbcrm_order_followup_settings() {
    if (!current_user_can('manage_options')) return;
    nocache_headers();
    $new_key = '';
    if (isset($_POST['tbcrm_followup_action'])) {
        check_admin_referer('tbcrm_order_followup_settings');
        $action = sanitize_key(wp_unslash($_POST['tbcrm_followup_action']));
        if ($action === 'rotate') {
            try {
                $candidate = bin2hex(random_bytes(32));
                if (update_option('tbcrm_order_followup_hash_v1', hash('sha256', $candidate), false)) {
                    $new_key = $candidate;
                }
            } catch (Throwable $e) {
                $new_key = '';
            }
        } elseif ($action === 'revoke') {
            delete_option('tbcrm_order_followup_hash_v1');
        }
    }
    $configured = (bool)get_option('tbcrm_order_followup_hash_v1', '');
    echo '<div class="wrap"><h1>CRM Order Follow-up</h1><p>Read-only connection to the Trustbaazaar CRM. No messages are sent, and no orders are edited.</p>';
    echo '<p><strong>Connection key:</strong> ' . ($configured ? 'Configured' : 'Not configured (disabled)') . '</p>';
    if ($new_key !== '') {
        echo '<div class="notice notice-success"><p>Copy this key into the CRM private server environment (TBCRM_WOO_FOLLOWUP_TOKEN). It is only shown once. Do not email or share it.</p><p><input class="large-text code" id="tbcrm-followup-new-key" type="text" readonly autocomplete="off" value="' . esc_attr($new_key) . '"></p></div>';
    }
    echo '<form method="post">';
    wp_nonce_field('tbcrm_order_followup_settings');
    echo '<button class="button button-primary" name="tbcrm_followup_action" value="rotate" type="submit">' . ($configured ? 'Rotate connection key' : 'Generate connection key') . '</button> ';
    if ($configured) echo '<button class="button" name="tbcrm_followup_action" value="revoke" type="submit">Revoke connection key (disable)</button>';
    echo '</form><p>Generating a replacement key immediately invalidates the previous key. Only the hash is stored.</p></div>';
}
function tbcrm_order_followup_phone($phone, $country) {
    $raw = trim((string)$phone);
    $digits = preg_replace('/[^0-9]/', '', $raw);
    if (substr($raw,0,1) === '+') $phone = '+' . $digits;
    elseif (strtoupper((string)$country) === 'IN' && preg_match('/^[6-9][0-9]{9}$/D', $digits)) $phone = '+91' . $digits;
    elseif (strtoupper((string)$country) === 'IN' && preg_match('/^91[6-9][0-9]{9}$/D', $digits)) $phone = '+' . $digits;
    else return '';
    return preg_match('/^\+[1-9][0-9]{7,14}$/D', $phone) ? $phone : '';
}
function tbcrm_order_followup_auth($request) {
    $secret = $request->get_header('x-tbcrm-order-key');
    $stored = get_option('tbcrm_order_followup_hash_v1', '');
    if (!is_ssl() || !is_string($stored) || !preg_match('/^[a-f0-9]{64}$/D', $stored)
        || !is_string($secret) || !preg_match('/^[a-f0-9]{64}$/D', $secret)
        || !hash_equals($stored, hash('sha256', $secret))) {
        return new WP_Error('tbcrm_unauthorized', 'Unauthorized', array('status' => 401));
    }
    return true;
}
add_action('rest_api_init', function () {
    register_rest_route('tbcrm-followup/v1', '/orders', array(
        'methods' => WP_REST_Server::READABLE,
        'permission_callback' => 'tbcrm_order_followup_auth',
        'callback' => 'tbcrm_order_followup_orders',
    ));
});
function tbcrm_order_followup_orders($request) {
    if (!function_exists('wc_get_orders')) return new WP_Error('tbcrm_unavailable', 'Unavailable', array('status' => 503));
    $page = max(1, min(200, absint($request->get_param('page'))));
    $status = (string)$request->get_param('status');
    $statuses = array_keys(wc_get_order_statuses());
    if ($status !== '' && $status !== 'all' && !in_array('wc-' . $status, $statuses, true)) {
        return new WP_Error('tbcrm_bad_status', 'Invalid status', array('status' => 400));
    }
    $args = array('type'=>'shop_order', 'limit'=>25, 'page'=>$page,
        'orderby'=>'date', 'order'=>'DESC', 'status'=>($status && $status !== 'all') ? array('wc-' . $status) : $statuses,
        'paginate'=>true);
    try {
        $result = wc_get_orders($args);
        $rows = array();
        foreach ($result->orders as $order) {
            if (!is_a($order,'WC_Order')) continue;
            $date = $order->get_date_created();
            $rows[] = array(
                'id'=>(int)$order->get_id(),
                'number'=>(string)$order->get_order_number(),
                'status'=>(string)$order->get_status(),
                'createdAt'=>$date ? gmdate('c', $date->getTimestamp()) : '',
                'name'=>sanitize_text_field(trim($order->get_billing_first_name().' '.$order->get_billing_last_name())),
                'phone'=>tbcrm_order_followup_phone($order->get_billing_phone(), $order->get_billing_country()),
                'total'=>(string)$order->get_total(),
                'currency'=>(string)$order->get_currency(),
                'paid'=>(bool)$order->is_paid(),
                'cod'=>$order->get_payment_method()==='cod',
                'whatsappConsent'=>$order->get_meta('_tbcrm_opt_in')==='yes',
                'courier'=>sanitize_text_field((string)$order->get_meta('_tbcrm_courier')),
                'tracking'=>sanitize_text_field((string)$order->get_meta('_tbcrm_tracking')),
                'adminUrl'=>esc_url_raw($order->get_edit_order_url()),
            );
        }
        $response = new WP_REST_Response(array('orders'=>$rows,'page'=>$page,'total'=>(int)$result->total,
            'totalPages'=>min(200,(int)$result->max_num_pages)), 200);
        $response->header('Cache-Control', 'private, no-store, max-age=0');
        $response->header('Pragma', 'no-cache');
        $response->header('X-Robots-Tag', 'noindex, nofollow, noarchive');
        return $response;
    } catch (Throwable $e) {
        return new WP_Error('tbcrm_unavailable', 'Unable to read orders', array('status' => 503));
    }
}
