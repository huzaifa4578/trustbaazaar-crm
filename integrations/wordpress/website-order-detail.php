<?php
/**
 * Additive, read-only order-detail endpoint. Depends on the existing
 * Trustbaazaar CRM Order Follow-up connector for the same private key.
 * Install as a separate global PHP snippet (omit the opening tag).
 */
defined('ABSPATH') || exit;
add_action('rest_api_init', function () {
    register_rest_route('tbcrm-followup/v1', '/orders/(?P<id>[1-9][0-9]{0,15})', array(
        'methods' => WP_REST_Server::READABLE,
        'permission_callback' => function ($request) {
            if (!function_exists('tbcrm_order_followup_auth')) {
                return new WP_Error('tbcrm_unauthorized', 'Unauthorized', array('status' => 401));
            }
            return tbcrm_order_followup_auth($request);
        },
        'callback' => 'tbcrm_order_detail_read',
    ));
});
function tbcrm_order_detail_text($value) {
    if (!is_scalar($value)) return '';
    $value = sanitize_text_field((string)$value);
    return function_exists('mb_substr') ? mb_substr($value, 0, 500) : substr($value, 0, 500);
}
function tbcrm_order_detail_address($order) {
    // Use fulfillment address, falling back to billing only when no shipping
    // address was supplied. Never include payment details or private notes.
    $a = $order->get_address('shipping');
    if (empty($a['address_1']) && empty($a['address_2'])) $a = $order->get_address('billing');
    $fields = array('first_name','last_name','address_1','address_2','city','state','postcode','country');
    $out = array();
    foreach ($fields as $field) $out[$field] = tbcrm_order_detail_text($a[$field] ?? '');
    return $out;
}
function tbcrm_order_detail_read($request) {
    if (!function_exists('wc_get_order') || !function_exists('tbcrm_order_followup_phone')) {
        return new WP_Error('tbcrm_unavailable','Unavailable',array('status'=>503));
    }
    try {
        $id = filter_var($request->get_param('id'), FILTER_VALIDATE_INT, array('options'=>array('min_range'=>1)));
        if (!$id || $id > 9007199254740991) return new WP_Error('tbcrm_bad_id','Invalid order',array('status'=>400));
        $order = wc_get_order($id);
        if (!is_a($order,'WC_Order') || $order->get_type() !== 'shop_order' || $order->get_status() === 'trash') {
            return new WP_Error('tbcrm_not_found','Order not found',array('status'=>404));
        }
        $date = $order->get_date_created();
        $items = array();
        $item_count = count($order->get_items('line_item'));
        foreach ($order->get_items('line_item') as $item) {
            if (count($items) >= 200) break;
            $variants = array();
            foreach (array('pa_size','size','pa_color','color','pa_colour','colour','pa_length','length') as $key) {
                $value = tbcrm_order_detail_text($item->get_meta($key,true));
                if ($value !== '') $variants[] = ucfirst(str_replace('pa_','',$key)).': '.$value;
            }
            $items[] = array(
                'name' => tbcrm_order_detail_text($item->get_name()),
                'quantity' => (int)$item->get_quantity(),
                'total' => (string)$item->get_total(),
                'options' => $variants,
            );
        }
        $response = new WP_REST_Response(array(
            'id'=>(int)$order->get_id(), 'number'=>(string)$order->get_order_number(),
            'status'=>(string)$order->get_status(), 'createdAt'=>$date ? gmdate('c',$date->getTimestamp()) : '',
            'name'=>tbcrm_order_detail_text(trim($order->get_billing_first_name().' '.$order->get_billing_last_name())),
            'phone'=>tbcrm_order_followup_phone($order->get_billing_phone(),$order->get_billing_country()),
            'total'=>(string)$order->get_total(), 'currency'=>(string)$order->get_currency(),
            'paid'=>(bool)$order->is_paid(),'cod'=>$order->get_payment_method()==='cod',
            'paymentMethod'=>tbcrm_order_detail_text($order->get_payment_method_title()),
            'shippingTotal'=>(string)$order->get_shipping_total(),
            'whatsappConsent'=>$order->get_meta('_tbcrm_opt_in')==='yes',
            'courier'=>tbcrm_order_detail_text($order->get_meta('_tbcrm_courier')),
            'tracking'=>tbcrm_order_detail_text($order->get_meta('_tbcrm_tracking')),
            'address'=>tbcrm_order_detail_address($order), 'items'=>$items, 'itemCount'=>$item_count
        ),200);
        $response->header('Cache-Control','private, no-store, max-age=0');
        $response->header('Pragma','no-cache');
        $response->header('X-Robots-Tag','noindex, nofollow, noarchive');
        return $response;
    } catch (Throwable $e) {
        return new WP_Error('tbcrm_unavailable','Unable to read order details',array('status'=>503));
    }
}
