<?php
// FILE: api.php
$cookiePath = rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/\\') . '/';
if ($cookiePath === '//') {
    $cookiePath = '/';
}

session_set_cookie_params([
    'lifetime' => 0,
    'path' => $cookiePath,
    'httponly' => true,
    'samesite' => 'Lax',
]);

if (session_status() !== PHP_SESSION_ACTIVE) {
    session_start();
}

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/db.php';

function out(bool $ok, string $msg = '', $data = null, int $code = 200): void {
    http_response_code($code);
    echo json_encode([
        'ok' => $ok,
        'msg' => $msg,
        'data' => $data,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

function getInput(): array {
    $raw = file_get_contents('php://input');
    $json = $raw ? json_decode($raw, true) : [];
    if (!is_array($json)) {
        $json = [];
    }
    return array_merge($_GET, $_POST, $json);
}

function requireRole(array $allowedRoles): void {
    $user = $_SESSION['user'] ?? null;
    if (!$user || !in_array($user['role'] ?? '', $allowedRoles, true)) {
        out(false, 'Sesi berakhir atau tidak memiliki hak akses.', null, 401);
    }
}

$action = trim((string)($_GET['action'] ?? ''));
$in = getInput();

// Peta kontrak action => [file_handler, nama_fungsi, role_yang_diizinkan]
$routes = [
    // Autentikasi Staf
    'auth_login'       => ['auth.php', 'handle_auth_login', null],
    'auth_me'          => ['auth.php', 'handle_auth_me', null],
    'auth_logout'      => ['auth.php', 'handle_auth_logout', null],

    // Pelanggan & Pemesanan (Publik)
    'menu_list'        => ['pesan.php', 'handle_menu_list', null],
    'voucher_check'    => ['pesan.php', 'handle_voucher_check', null],
    'order_create'     => ['pesan.php', 'handle_order_create', null],
    'order_status'     => ['pesan.php', 'handle_order_status', null],
    'order_rating'     => ['pesan.php', 'handle_order_rating', null],

    // KDS (Bar & Dapur)
    'kds_list'         => ['kds.php', 'handle_kds_list', ['bar', 'dapur', 'owner']],
    'kds_update'       => ['kds.php', 'handle_kds_update', ['bar', 'dapur', 'owner']],

    // Kasir
    'kasir_orders'     => ['kasir.php', 'handle_kasir_orders', ['kasir', 'owner']],
    'kasir_pay'        => ['kasir.php', 'handle_kasir_pay', ['kasir', 'owner']],
    'kasir_cancel'     => ['kasir.php', 'handle_kasir_cancel', ['kasir', 'owner']],

    // Owner
    'owner_dashboard'  => ['owner.php', 'handle_owner_dashboard', ['owner']],
    'owner_menu_save'  => ['owner.php', 'handle_owner_menu_save', ['owner']],
    'owner_menu_del'   => ['owner.php', 'handle_owner_menu_del', ['owner']],
    'owner_voucher'    => ['owner.php', 'handle_owner_voucher', ['owner']],

    // Mini Game (Publik)
    'game_submit'      => ['game.php', 'handle_game_submit', null],
    'game_leaderboard' => ['game.php', 'handle_game_leaderboard', null],
];

if ($action === 'config') {
    out(true, 'Konfigurasi dimuat', [
        'app_name' => 'Smart F&B Kala Rasa',
        'total_tables' => 20,
        'table_areas' => [
            ['name' => 'Indoor', 'min' => 1, 'max' => 12],
            ['name' => 'Outdoor', 'min' => 13, 'max' => 20],
        ],
        'options' => OPTIONS,
    ]);
}

if (!isset($routes[$action])) {
    out(false, 'Action tidak dikenali: ' . $action, null, 404);
}

[$file, $fn, $allowedRoles] = $routes[$action];

if ($allowedRoles !== null) {
    requireRole($allowedRoles);
}

$handlerPath = __DIR__ . '/api/' . $file;
if (!file_exists($handlerPath)) {
    out(false, 'File handler tidak ditemukan.', null, 500);
}

require_once $handlerPath;

if (!function_exists($fn)) {
    out(false, 'Fungsi handler belum diimplementasikan.', null, 501);
}

try {
    $fn($in);
} catch (Throwable $e) {
    out(false, 'Kesalahan server: ' . $e->getMessage(), null, 500);
}