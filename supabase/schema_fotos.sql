-- =====================================================================
-- FL Gestão — Parte 6: fotos dos produtos/vinhos (rodar depois de schema_adega_estoque.sql). Idempotente.
-- As fotos ficam no Storage, bucket público 'fl-fotos' (só imagens de produto; nada sensível).
-- =====================================================================
alter table fl_produtos add column if not exists foto_url text;
insert into storage.buckets(id,name,public) values ('fl-fotos','fl-fotos',true) on conflict (id) do update set public=true;
drop policy if exists fl_fotos_sel on storage.objects;
drop policy if exists fl_fotos_ins on storage.objects;
drop policy if exists fl_fotos_upd on storage.objects;
drop policy if exists fl_fotos_del on storage.objects;
create policy fl_fotos_sel on storage.objects for select using (bucket_id='fl-fotos');
create policy fl_fotos_ins on storage.objects for insert with check (bucket_id='fl-fotos' and (fl_master() or fl_pode_roca()));
create policy fl_fotos_upd on storage.objects for update using (bucket_id='fl-fotos' and (fl_master() or fl_pode_roca()));
create policy fl_fotos_del on storage.objects for delete using (bucket_id='fl-fotos' and fl_master());
