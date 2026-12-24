delete from authRecords
where client_id = :client_id or token = :token;
