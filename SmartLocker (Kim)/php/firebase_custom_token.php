<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
require_once __DIR__ . '/security.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Only POST requests are allowed.']);
    exit;
}

$user = requireRole('student', 'admin');

function firebaseBase64UrlEncode(string $value): string
{
    return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
}

function createFirebaseCustomToken(string $uid, array $claims): string
{
    $accountPath = getenv('FIREBASE_SERVICE_ACCOUNT_PATH');
    if (!$accountPath) {
        throw new RuntimeException('FIREBASE_SERVICE_ACCOUNT_PATH is not configured.');
    }

    $resolvedPath = realpath($accountPath);
    if ($resolvedPath === false || !is_readable($resolvedPath)) {
        throw new RuntimeException('The Firebase service account file is unavailable.');
    }

    $documentRoot = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
    if ($documentRoot !== false) {
        $documentRootPrefix = rtrim(strtolower($documentRoot), '\\/') . DIRECTORY_SEPARATOR;
        if (str_starts_with(strtolower($resolvedPath), $documentRootPrefix)) {
            throw new RuntimeException('The Firebase service account must be outside the web root.');
        }
    }

    $serviceAccount = json_decode(
        (string) file_get_contents($resolvedPath),
        true,
        512,
        JSON_THROW_ON_ERROR
    );
    if (
        ($serviceAccount['project_id'] ?? null) !== 'umak-smartlocker'
        || empty($serviceAccount['client_email'])
        || empty($serviceAccount['private_key'])
    ) {
        throw new RuntimeException('The Firebase service account is not valid for this project.');
    }

    $now = time();
    $header = [
        'alg' => 'RS256',
        'typ' => 'JWT',
    ];
    if (!empty($serviceAccount['private_key_id'])) {
        $header['kid'] = $serviceAccount['private_key_id'];
    }
    $payload = [
        'iss' => $serviceAccount['client_email'],
        'sub' => $serviceAccount['client_email'],
        'aud' => 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
        'iat' => $now,
        'exp' => $now + 3600,
        'uid' => $uid,
        'claims' => $claims,
    ];

    $unsignedToken = firebaseBase64UrlEncode(json_encode($header, JSON_THROW_ON_ERROR))
        . '.'
        . firebaseBase64UrlEncode(json_encode($payload, JSON_THROW_ON_ERROR));
    $privateKey = openssl_pkey_get_private($serviceAccount['private_key']);
    if ($privateKey === false) {
        throw new RuntimeException('The Firebase service account private key is invalid.');
    }

    if (!openssl_sign($unsignedToken, $signature, $privateKey, OPENSSL_ALGO_SHA256)) {
        throw new RuntimeException('Unable to sign the Firebase custom token.');
    }

    return $unsignedToken . '.' . firebaseBase64UrlEncode($signature);
}

try {
    if ($user['role'] === 'admin') {
        $firebaseUid = 'E8isWk3WidP6IBMHykedehK6tJg2';
        $claims = ['role' => 'admin'];
    } else {
        $statement = getDatabaseConnection()->prepare(
            'SELECT firebase_uid FROM users WHERE id = :id LIMIT 1'
        );
        $statement->execute([':id' => $user['id']]);
        $firebaseUid = $statement->fetchColumn();
        if (!is_string($firebaseUid) || $firebaseUid === '') {
            http_response_code(409);
            echo json_encode([
                'success' => false,
                'message' => 'Your account is not linked to Firebase yet. Please contact the administrator.',
            ]);
            exit;
        }
        $claims = ['role' => 'student'];
    }

    echo json_encode([
        'success' => true,
        'uid' => $firebaseUid,
        'token' => createFirebaseCustomToken($firebaseUid, $claims),
    ]);
} catch (Throwable $exception) {
    error_log('Firebase custom token error: ' . $exception->getMessage());
    http_response_code(503);
    echo json_encode([
        'success' => false,
        'message' => 'Firebase access is not configured. Please contact the administrator.',
    ]);
}
