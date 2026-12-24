select name, passwordHash, rowId as 'id'
from clients
where name = :name;
