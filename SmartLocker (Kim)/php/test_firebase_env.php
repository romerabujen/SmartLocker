<?php

$path = getenv('FIREBASE_SERVICE_ACCOUNT_PATH');

if (!$path) {
    die("ERROR: Environment variable not found.");
}

if (!is_readable($path)) {
    die("ERROR: Service account file cannot be read.");
}

echo "SUCCESS: Firebase service account file is accessible!";
?>