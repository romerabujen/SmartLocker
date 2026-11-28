-- Create the administrator accounts table and provision the initial admin account.
USE SmartLocker;

CREATE TABLE IF NOT EXISTS admins (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT IGNORE INTO admins (username, email, password_hash)
VALUES (
  'lockeradmin',
  'lockeradminn@gmail.com',
  '$2y$10$c3B7G37F6RrgCVla0UjSKe22f7SOARXMv34CGk5NK9aPyLZn.djmC'
);
