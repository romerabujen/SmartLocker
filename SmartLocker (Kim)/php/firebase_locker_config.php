<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
require_once __DIR__ . '/security.php';

requireRole('admin');

try {
    $statement = getDatabaseConnection()->prepare(
        "SELECT l.locker_number AS locker_id, ll.building, ll.floor, ll.area,
                u.student_id, u.firebase_uid,
                CONCAT_WS(' ', u.first_name, u.last_name) AS student_name
         FROM locker_assignments a
         INNER JOIN lockers l ON l.id = a.locker_id
         INNER JOIN locker_locations ll ON ll.id = l.location_id
         INNER JOIN users u ON u.id = a.user_id
         WHERE l.locker_number = :locker_id AND a.status = 'active'
         ORDER BY a.assigned_at DESC
         LIMIT 2"
    );
    $statement->execute([':locker_id' => 'HPSB-F01-L01']);
    $assignments = $statement->fetchAll();

    if (
        count($assignments) !== 1
        || $assignments[0]['student_id'] !== 'K12150070'
        || $assignments[0]['firebase_uid'] !== 'XcdtGZqcBpMRdY3MNJdLNr4kPCv1'
        || $assignments[0]['building'] !== 'HPSB'
        || $assignments[0]['floor'] !== 'Floor 1'
        || strtolower((string) $assignments[0]['area']) !== 'main locker area'
    ) {
        http_response_code(409);
        echo json_encode([
            'success' => false,
            'message' => 'The current locker assignment or Firebase identity does not match the confirmed setup.',
        ]);
        exit;
    }

    echo json_encode(['success' => true, 'locker' => $assignments[0]]);
} catch (Throwable $exception) {
    error_log('Firebase locker configuration error: ' . $exception->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Unable to verify the existing locker assignment.',
    ]);
}
