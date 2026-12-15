<?php
// FILE: api/auth.php

function handle_auth_login(array $in): void {
    $username = strtolower(trim((string)($in['username'] ?? '')));
    $password = (string)($in['password'] ?? '');

    if ($username === '' || $password === '') {
        out(false, 'Username dan password wajib diisi.');
    }

    $pdo = db();
    ensure_default_users($pdo);

    $stmt = $pdo->prepare('SELECT id, username, name, password_hash, role, is_active FROM users WHERE username = ? LIMIT 1');
    $stmt->execute([$username]);
    $user = $stmt->fetch();

    if (!$user || (int)$user['is_active'] === 0 || !password_verify($password, $user['password_hash'])) {
        out(false, 'Username atau password salah.', null, 401);
    }

    session_regenerate_id(true);
    $_SESSION['user'] = [
        'id' => (int)$user['id'],
        'username' => $user['username'],
        'name' => $user['name'],
        'role' => $user['role'],
    ];

    out(true, 'Login berhasil', $_SESSION['user']);
}

function handle_auth_me(array $in): void {
    if (empty($_SESSION['user'])) {
        out(false, 'Belum login.', null, 401);
    }
    out(true, 'Sesi aktif', $_SESSION['user']);
}

function handle_auth_logout(array $in): void {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
    }
    session_destroy();
    out(true, 'Berhasil logout.');
}