<?php
// FILE: api/game.php

function handle_game_submit(array $in): void {
    $orderCode = strtoupper(trim((string)($in['order_code'] ?? '')));
    $playerName = mb_substr(trim((string)($in['player_name'] ?? 'Tamu')), 0, 60);
    $moves = (int)($in['moves'] ?? 0);
    $timeSec = (int)($in['time_sec'] ?? 0);

    if ($playerName === '') {
        $playerName = 'Tamu';
    }
    if ($moves < 8 || $timeSec < 1) {
        out(false, 'Data permainan tidak valid.');
    }

    // Hitung skor ulang di server agar konsisten
    $score = max(100, 1000 - ($moves * 15) - ($timeSec * 3));

    $pdo = db();
    $stmt = $pdo->prepare('
        INSERT INTO game_scores (order_code, player_name, moves, time_sec, score)
        VALUES (?, ?, ?, ?, ?)
    ');
    $stmt->execute([
        $orderCode !== '' ? $orderCode : null,
        $playerName,
        $moves,
        $timeSec,
        $score,
    ]);

    out(true, 'Skor berhasil disimpan ke leaderboard!', [
        'score' => $score,
    ]);
}

function handle_game_leaderboard(array $in): void {
    $pdo = db();
    $stmt = $pdo->prepare('
        SELECT id, order_code, player_name, moves, time_sec, score, created_at
        FROM game_scores
        ORDER BY score DESC, time_sec ASC, moves ASC
        LIMIT 10
    ');
    $stmt->execute();
    $rows = $stmt->fetchAll();

    out(true, 'Leaderboard dimuat', $rows);
}