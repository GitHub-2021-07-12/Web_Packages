-- pragma foreign_keys = 'on';
-- pragma journal_mode = 'wal';

drop table if exists authRecords;
create table if not exists authRecords (
    client_id int,
    `date` dateTime default current_timeStamp,
    token text,

    foreign key (client_id) references clients (rowId),
    unique (token)
);

drop table if exists clients;
create table if not exists clients (
    `date` dateTime default current_timeStamp,
    -- id integer primary key,
    -- id int primary key,
    name text,
    passwordHash text,

    unique (name)
);

vacuum;
