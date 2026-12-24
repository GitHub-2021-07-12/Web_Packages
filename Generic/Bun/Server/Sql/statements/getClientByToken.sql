select
    clients.name, clients.passwordHash, clients.rowId as 'id',
    authRecords.token
from
    clients
    left join authRecords on authRecords.client_id = clients.rowId
where authRecords.token = :token and unixEpoch() - unixEpoch(authRecords.date) < :expiration;
