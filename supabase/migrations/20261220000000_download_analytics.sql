-- Downloads for the analytics page.
--
--   site_download_analytics()   downloads per theme per day over the last 30
--                               days (theme_downloads_daily keeps no more).
--                               Admins only. All-time totals per theme are
--                               already public in theme_stats.

create function public.site_download_analytics()
returns table (slug text, day date, downloads integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can see analytics.' using errcode = '42501';
  end if;
  return query
    select d.slug, d.day, d.downloads
      from public.theme_downloads_daily d
     where d.day > current_date - 30
     order by d.day, d.slug;
end;
$$;

revoke all on function public.site_download_analytics() from public, anon;
grant execute on function public.site_download_analytics() to authenticated, service_role;
