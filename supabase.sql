create table if not exists users (
  telegram_id bigint primary key,
  username text,
  name text,
  phone text,
  phone_verified boolean not null default false,
  last_active_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_users_last_active on users(last_active_at desc);
create index if not exists idx_users_verified on users(phone_verified);

create table if not exists code_types (
  id bigserial primary key,
  key text unique not null,
  label text not null,
  created_at timestamptz not null default now()
);

create table if not exists codes (
  id bigserial primary key,
  code_type_id bigint not null references code_types(id) on delete cascade,
  code text not null,
  expires_at timestamptz not null,
  claimed_by_telegram_id bigint references users(telegram_id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(code_type_id, code)
);

create index if not exists idx_codes_type_claimed on codes(code_type_id, claimed_by_telegram_id);
create index if not exists idx_codes_expires on codes(expires_at);

create table if not exists code_claims (
  id bigserial primary key,
  telegram_id bigint not null references users(telegram_id) on delete cascade,
  code_id bigint not null references codes(id) on delete cascade,
  code_type_id bigint not null references code_types(id) on delete cascade,
  claimed_at timestamptz not null default now()
);

create index if not exists idx_claims_user_type on code_claims(telegram_id, code_type_id, claimed_at desc);

create table if not exists user_interactions (
  id bigserial primary key,
  telegram_id bigint not null references users(telegram_id) on delete cascade,
  code_type_id bigint not null references code_types(id) on delete cascade,
  clicked_at timestamptz not null default now(),
  unique(telegram_id, code_type_id)
);

create index if not exists idx_interactions_type on user_interactions(code_type_id, clicked_at desc);

create table if not exists content_configs (
  key text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists inline_buttons (
  id bigserial primary key,
  text text not null,
  url text not null,
  display_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_inline_buttons_active_order on inline_buttons(is_active, display_order asc);

create table if not exists support_threads (
  id bigserial primary key,
  telegram_id bigint not null unique references users(telegram_id) on delete cascade,
  status text not null default 'open',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists support_messages (
  id bigserial primary key,
  thread_id bigint not null references support_threads(id) on delete cascade,
  sender_type text not null check (sender_type in ('user', 'admin')),
  sender_telegram_id bigint not null,
  message_type text not null check (message_type in ('text', 'photo')),
  text_content text,
  photo_file_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_support_messages_thread on support_messages(thread_id, created_at desc);

create table if not exists bot_groups (
  group_id bigint primary key,
  title text,
  chat_type text not null check (chat_type in ('group', 'supergroup')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_bot_groups_active on bot_groups(is_active);

create table if not exists group_schedules (
  id bigserial primary key,
  group_id bigint not null references bot_groups(group_id) on delete cascade,
  schedule_kind text not null check (schedule_kind in ('daily', 'one_time')),
  run_time text,
  run_at timestamptz,
  message_type text not null check (message_type in ('text', 'photo', 'video')),
  text_content text,
  media_file_id text,
  is_enabled boolean not null default true,
  next_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_group_schedules_due on group_schedules(is_enabled, next_run_at);

create table if not exists broadcasts (
  id bigserial primary key,
  admin_telegram_id bigint not null,
  message_type text not null check (message_type in ('text', 'photo', 'photo_text', 'voice', 'video', 'gif', 'mp4')),
  text_content text,
  photo_file_id text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'cancelled', 'failed')),
  total_users int not null default 0,
  sent_count int not null default 0,
  failed_count int not null default 0,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists admin_actions (
  id bigserial primary key,
  admin_telegram_id bigint not null,
  action_type text not null,
  payload jsonb,
  created_at timestamptz not null default now()
);

insert into code_types(key, label)
values
  ('newbie', '🎁 Code Tân Thủ'),
  ('thankyou', '💎 Code Tri Ân'),
  ('google', '🔎 Code Google'),
  ('facebook', '📚 Code Facebook'),
  ('daily', '🎁 Phần Thưởng Hàng Ngày')
on conflict (key) do nothing;

insert into content_configs(key, data)
values
  ('welcome', '{"text": "💥 <b>CÁC CHƯƠNG TRÌNH KHUYẾN MẠI TẠI BETVIP</b>\n🥇 Tặng 1.000% Lần Nạp Đầu!\n💥 Hoàn cược Slot 20%\n💎 Tri Ân hàng ngày lên đến 50%\n🏅 Đua Top Tài Xỉu hấp dẫn\n🔥 Live Casino - PG Slot - PP Slot\n💵 Bắn Cá Jili, JBD sống động\n\n🌟 <b>TẶNG BẠN CODE TÂN THỦ</b>\n💵 Mệnh giá: <b>50,000đ</b>\n⏳ Hiệu lực hết ngày 19-03-2026 \n🍀 Chúc bạn chơi game may mắn\n🌐 <b>Chơi Ngay</b>: https://taibet.net/taiapp.html\n\n💌 <b>Mã</b>: NXHYWYYHP","photo_file_id": "AgACAgUAAxkBAAIBbGm8KL3ndvZML0C0Mxe9AudZ_5JWAAJ_DmsbIFXhVezJdbhwfB-FAQADAgADeQADOgQ"}'::jsonb),
  ('verify_prompt', '{"text":"🟢 <b>BETVIP</b> chúc bạn chơi game vui vẻ. Chúng tôi có rất nhiều ưu đãi và chương trình khuyến mãi dành cho quý khách hàng.\n\n📱 <b>Xác Thực Tài Khoản</b> để nhận thêm:\n🎁 Tặng 50.000.000 Khi Đăng Ký\n💎 Tặng 1.000% Lần Nạp Đầu\n⚡️ Code Dành Cho Khách Vip\n💸 Code Hoàn Cược Slot\n💥 Code Tri Ân Hàng Ngày\n💵 Code Điểm Danh Hàng Ngày\n\n🛑 <b><i>Tất cả thông tin quý khách hàng cung cấp đều được bảo mật, chúng tôi không lưu trữ, không cung cấp cho bên thứ 3 !</i></b>"}'::jsonb)
on conflict (key) do nothing;
