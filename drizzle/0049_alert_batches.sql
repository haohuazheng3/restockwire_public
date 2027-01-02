-- One batch, one alert for the retailer sections (lib/alerts/batches.ts). Per section and job: the last time the
-- item was seen on the shelf, and when the batch it belongs to began. Times are epoch milliseconds.
create table if not exists alert_batches (
  section text not null,
  job text not null,
  listed bigint not null,
  batch bigint not null,
  primary key(section, job)
);
