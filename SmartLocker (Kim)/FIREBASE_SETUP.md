# Firebase locker integration

The rules in `database/firebase.rules.json` are a local draft only. They have not been published to Firebase. A local Realtime Database Rules Emulator suite is provided under `tests/`.

The website keeps its existing PHP/MySQL login. After login, PHP issues a short-lived Firebase custom token for the verified Firebase UID and role. The signing service-account file is read only by PHP and must be kept outside `C:\xampp\htdocs`; it is never sent to website JavaScript.

## Required setup

1. Run `database/migration_firebase_identity.sql` against the existing `SmartLocker` database. It verifies the active `HPSB-F01-L01` assignment still belongs to the confirmed student, rejects conflicting UID mappings, and only then links the Firebase UID. It does not create or alter an assignment.
2. Create/download a service-account JSON for the existing Firebase project and store it outside the web root. Set the Apache/PHP environment variable `FIREBASE_SERVICE_ACCOUNT_PATH` to its absolute path, then restart Apache. Never put this file in the project or commit it.
3. Publish `database/firebase.rules.json` as the Realtime Database rules for the existing project. These rules default-deny all access; the admin UID can monitor logs, the student UID can read only the assigned locker and its student-scoped logs, and the device UID can append validated logs and update only that locker's physical status/heartbeat.
4. Open the Admin Control Center once after deploying the rules and configuring the service account. Its admin-only transactions create missing metadata for the known locker and the two card mappings confirmed by the owner without replacing existing values; they stop and report conflicts rather than overwriting mismatched Firebase data.
5. Upload the updated `SmartLocker.ino` to the existing ESP32. The two existing authorized card UIDs and GPIO/servo behavior are unchanged. The sketch writes every attempted scan to the admin log, and writes to the student log only when the scan is granted and the card mapping matches the assigned student's UID.

The existing authorized card keys `832E5C4D` and `91C9B366` have both been confirmed as belonging to the existing assigned student. The admin dashboard seeds these mappings only when absent and refuses to replace conflicting data. Log `studentUid` and `studentName` are accepted only when they match the card mapping and existing locker assignment. Unknown cards are recorded in the admin log without student identity. The student dashboard reads `/accessLogs` using a query ordered by `studentUid` and equal to the authenticated student's UID; the rules require that exact query and the active locker assignment. The dashboard then displays only records for the assigned locker. Therefore registered-card events carrying that student's UID, including DENIED events, can appear in both dashboards, while unregistered attempts remain admin-only.

## Firebase data layout

```json
{
  "lockers": {
    "HPSB-F01-L01": {
      "lockerId": "HPSB-F01-L01",
      "building": "HPSB",
      "floor": "Floor 1",
      "area": "Main Locker Area",
      "lockerNumber": "Locker 01",
      "deviceId": "ESP32-LOCKER-01",
      "assignedStudentUid": "XcdtGZqcBpMRdY3MNJdLNr4kPCv1",
      "assignedStudentName": "Verified Student Name",
      "status": "LOCKED",
      "lastSeenAt": 1790000000000
    }
  },
  "accessLogs": {
    "ESP32-generated-log-id": {
      "lockerId": "HPSB-F01-L01",
      "building": "HPSB",
      "floor": "Floor 1",
      "area": "Main Locker Area",
      "lockerNumber": "Locker 01",
      "deviceId": "ESP32-LOCKER-01",
      "cardUID": "83 2E 5C 4D",
      "cardKey": "832E5C4D",
      "status": "GRANTED",
      "action": "UNLOCK",
      "timestamp": 1790000000000,
      "studentUid": "XcdtGZqcBpMRdY3MNJdLNr4kPCv1",
      "studentName": "Verified name from the existing MySQL record"
    }
  },
  "studentAccessLogs": {
    "XcdtGZqcBpMRdY3MNJdLNr4kPCv1": {
      "HPSB-F01-L01": {
        "ESP32-generated-log-id": {
          "lockerId": "HPSB-F01-L01",
          "building": "HPSB",
          "floor": "Floor 1",
          "area": "Main Locker Area",
          "lockerNumber": "Locker 01",
          "deviceId": "ESP32-LOCKER-01",
          "cardUID": "83 2E 5C 4D",
          "cardKey": "832E5C4D",
          "status": "GRANTED",
          "action": "UNLOCK",
          "timestamp": 1790000000000
        }
      }
    }
  },
  "rfidCards": {
    "832E5C4D": {
      "studentUid": "XcdtGZqcBpMRdY3MNJdLNr4kPCv1",
      "studentName": "Verified name from the existing MySQL record"
    },
    "91C9B366": {
      "studentUid": "XcdtGZqcBpMRdY3MNJdLNr4kPCv1",
      "studentName": "Verified name from the existing MySQL record"
    }
  }
}
```

The device reads only the scanned card's mapping. The admin log can include the verified student identity; the separate student-scoped copy omits identity fields and is written only for a GRANTED event whose card mapping matches the assigned student. The ESP32 sends atomic root-level multi-path PATCHes so its rules grant access only to the specific status, heartbeat, and append-only log paths; it has no write grant for the locker parent. The RTDB server resolves each `timestamp`/`lastSeenAt` `{\".sv\":\"timestamp\"}` value to milliseconds. Rules allow older event timestamps but still reject future timestamps. Queued events currently use a server timestamp when uploaded, so an offline event's timestamp represents upload time. The ESP32 stores up to ten access updates in its local Preferences queue and continues its existing physical operation if Firebase logging fails. If the device remains offline after that queue fills, later events cannot be guaranteed to reach Firebase; this best-effort offline behavior was retained as requested.

## Runtime and testing

### Rules Emulator tests

These tests use the isolated `demo-smartlocker` project ID and local Database Emulator; they do not connect to or modify the existing Firebase project. Install Node.js, then run:

```powershell
npm install
npm run test:rules
```

The suite covers admin/student/device permissions, append-only access logs, student-log mapping and GRANTED-only restrictions, RFID key restrictions, unauthenticated access, and admin restrictions on assigned/device-managed fields. The fixture uses a synthetic student display name and test-only database contents.

Run the app through XAMPP at `http://localhost/SmartLocker/`; the existing login and data APIs are PHP and cannot run under VS Code Live Server alone. Sign in with the existing admin account, open Locker Monitoring, and confirm the metadata transaction succeeds. Then sign in with the existing student account mapped to the confirmed UID and check My Assigned Locker and Access History. Scan both existing authorized cards (alternating unlock/lock) and an unregistered card. Confirm admin sees all attempts, the student sees only events copied to their assigned locker, and the displayed lock status follows successful scans.

If Firebase custom-token exchange reports configuration unavailable, check the Apache environment variable, service-account project, and Identity Toolkit API. Never place service-account JSON, Firebase device passwords, or other credentials in frontend files.
