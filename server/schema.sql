create table if not exists users(id serial primary key,email text unique not null,password text not null,active boolean default true,version int default 0);
create table if not exists roles(name text primary key);
create table if not exists permissions(role text references roles,scope text,primary key(role,scope));
create table if not exists user_roles(user_id int primary key references users,role text not null references roles);
create table if not exists orders(id serial primary key,order_number uuid unique default gen_random_uuid(),user_id int references users,restaurant_id text not null,partner int references users,status text default 'PLACED',address text not null,total int not null,created_at timestamptz(3) default now());
create index if not exists history on orders(user_id,created_at desc,id desc);
create index if not exists queue on orders(restaurant_id,status);
create index if not exists store_history on orders(restaurant_id,created_at desc,id desc);
create index if not exists jobs on orders(partner,created_at desc,id desc);
create unique index if not exists one_job on orders(partner) where status in ('ASSIGNED','CLAIMED','PICKED_UP');
create table if not exists order_items(order_id int references orders,item text,name text,price int,qty int,primary key(order_id,item));
create table if not exists payments(order_id int primary key references orders,amount int,status text default 'COD_DUE');
create table if not exists audit_logs(id serial primary key,actor int references users,action text,target text,created_at timestamptz default now());

create index if not exists active_assignments on orders(partner,status);

alter table users alter column email drop not null, alter column password drop not null;
alter table users add column if not exists external_id text unique, add column if not exists phone text unique;

create table if not exists partner_applications(
 id serial primary key, name text not null, email text not null, phone text not null,
 role text not null check(role in ('RESTAURANT_OWNER','DELIVERY_PARTNER')),
 address text not null, detail text not null, registration text not null,
 status text not null default 'pending' check(status in ('pending','approved','rejected','activated')),
 created_at timestamptz default now(), reviewed_by int references users,
 reviewed_at timestamptz, invite_hash text unique, expires_at timestamptz, sent_at timestamptz);
create unique index if not exists open_partner_request on partner_applications(email) where status in ('pending','approved');
create index if not exists partner_queue on partner_applications(status,id desc);
