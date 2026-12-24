delete from authRecords
where client_id = :client_id and unixEpoch() - unixEpoch(`date`) >= :expiration;
