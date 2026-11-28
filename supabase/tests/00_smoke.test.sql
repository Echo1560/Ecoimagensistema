begin;
select plan(1);
select ok(true, 'pgTAP está disponible y la base arranca');
select * from finish();
rollback;
