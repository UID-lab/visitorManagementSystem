-- Local dev only: use the legacy plugin so mysql2 can auth without TLS/public-key retrieval.
ALTER USER 'vms'@'%' IDENTIFIED WITH mysql_native_password BY 'vms';
FLUSH PRIVILEGES;
