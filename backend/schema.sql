-- =========================================================
-- AIETNEST HOSTEL MANAGEMENT — POSTGRESQL SCHEMA (v1)
-- Enforce strict relational integrity, constraints, and indexes
-- =========================================================

CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  usn VARCHAR(20) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  branch VARCHAR(120) NOT NULL DEFAULT '',
  mail VARCHAR(160) NOT NULL DEFAULT '',
  contact_number VARCHAR(30) NOT NULL DEFAULT '',
  guardian_contact VARCHAR(30) NOT NULL DEFAULT '',
  hostel_block VARCHAR(100) NOT NULL DEFAULT '',
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  current_semester SMALLINT NOT NULL DEFAULT 1 CHECK (current_semester BETWEEN 1 AND 8),
  academic_year VARCHAR(40) NOT NULL DEFAULT '',
  avatar_uri TEXT,
  leaves_count NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (leaves_count >= 0),
  is_outing_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  outing_block_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS students (
  usn VARCHAR(20) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  hostel_block VARCHAR(100) NOT NULL DEFAULT '',
  branch VARCHAR(120) NOT NULL DEFAULT '',
  year VARCHAR(40) NOT NULL DEFAULT '',
  guardian_contact VARCHAR(30) NOT NULL DEFAULT '',
  device_model VARCHAR(120) NOT NULL DEFAULT '',
  active_device_id VARCHAR(120) NOT NULL DEFAULT '',
  is_inside_campus BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_auth (
  usn VARCHAR(20) PRIMARY KEY,
  email VARCHAR(160) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  password_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_auth (
  role VARCHAR(20) PRIMARY KEY CHECK (role IN ('AO', 'Warden', 'SWO', 'HOD', 'Guard')),
  role_name VARCHAR(120) NOT NULL,
  admin_name VARCHAR(120) NOT NULL,
  department VARCHAR(160) NOT NULL DEFAULT '',
  email VARCHAR(160) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS outings (
  id VARCHAR(80) PRIMARY KEY,
  registration_id VARCHAR(120) UNIQUE NOT NULL,
  barcode VARCHAR(140) NOT NULL,
  usn VARCHAR(20) NOT NULL,
  student_name VARCHAR(120) NOT NULL,
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  hostel_block VARCHAR(100) NOT NULL DEFAULT '',
  outing_type VARCHAR(60) NOT NULL,
  out_date DATE NOT NULL,
  out_time VARCHAR(30) NOT NULL,
  expected_in_time VARCHAR(30) NOT NULL,
  check_out_time VARCHAR(40),
  check_out_timestamp BIGINT,
  check_out_gate VARCHAR(100),
  check_out_guard VARCHAR(120),
  check_in_time VARCHAR(40),
  check_in_gate VARCHAR(100),
  check_in_guard VARCHAR(120),
  destination VARCHAR(200) NOT NULL DEFAULT '',
  purpose TEXT NOT NULL DEFAULT '',
  contact_number VARCHAR(30) NOT NULL DEFAULT '',
  emergency_contact VARCHAR(30) NOT NULL DEFAULT '',
  applied_at VARCHAR(40) NOT NULL DEFAULT '',
  status VARCHAR(40) NOT NULL CHECK (status IN ('Outpass Generated', 'Exited Gate', 'Returned & Closed')),
  outpass_token VARCHAR(40) UNIQUE NOT NULL,
  qr_code_value VARCHAR(120),
  is_govt_holiday_outing BOOLEAN NOT NULL DEFAULT FALSE,
  movement_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_outings_usn ON outings(usn);
CREATE INDEX IF NOT EXISTS idx_outings_status ON outings(status);
CREATE INDEX IF NOT EXISTS idx_outings_created_at ON outings(created_at DESC);

CREATE TABLE IF NOT EXISTS leaves (
  id VARCHAR(80) PRIMARY KEY,
  registration_id VARCHAR(120) UNIQUE NOT NULL,
  barcode VARCHAR(140) NOT NULL,
  usn VARCHAR(20) NOT NULL,
  student_name VARCHAR(120) NOT NULL,
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  leave_type VARCHAR(80) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  start_session VARCHAR(20) NOT NULL DEFAULT 'Morning',
  return_session VARCHAR(20) NOT NULL DEFAULT 'Morning',
  departure_time VARCHAR(30),
  expected_return_time VARCHAR(30),
  total_days NUMERIC(6,2) NOT NULL CHECK (total_days > 0),
  charged_days NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (charged_days >= 0),
  reason TEXT NOT NULL DEFAULT '',
  destination VARCHAR(200) NOT NULL DEFAULT '',
  applied_date DATE NOT NULL,
  status VARCHAR(30) NOT NULL CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Escalated')),
  gate_token VARCHAR(40),
  token_generated_at TIMESTAMPTZ,
  is_govt_holiday BOOLEAN NOT NULL DEFAULT FALSE,
  holiday_name VARCHAR(140) NOT NULL DEFAULT '',
  is_auto_approved BOOLEAN NOT NULL DEFAULT FALSE,
  is_emergency BOOLEAN NOT NULL DEFAULT FALSE,
  is_duplicate_coupon BOOLEAN NOT NULL DEFAULT FALSE,
  is_compensation_pass BOOLEAN NOT NULL DEFAULT FALSE,
  duplicate_coupon_number VARCHAR(60),
  compensation_pass_number VARCHAR(60),
  medical_document_uri TEXT,
  medical_document_name VARCHAR(160),
  remarks TEXT,
  check_in_time VARCHAR(60),
  check_in_gate VARCHAR(100),
  check_in_guard VARCHAR(120),
  approval_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  movement_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_leaves_usn ON leaves(usn);
CREATE INDEX IF NOT EXISTS idx_leaves_status ON leaves(status);
CREATE INDEX IF NOT EXISTS idx_leaves_created_at ON leaves(created_at DESC);

CREATE TABLE IF NOT EXISTS grievances (
  id VARCHAR(80) PRIMARY KEY,
  usn VARCHAR(20) NOT NULL,
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  category VARCHAR(80) NOT NULL,
  title VARCHAR(160),
  description TEXT NOT NULL,
  photo_uri TEXT,
  urgency VARCHAR(20) NOT NULL DEFAULT 'Medium',
  status VARCHAR(30) NOT NULL DEFAULT 'Submitted',
  assigned_to VARCHAR(120),
  admin_remark TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at_text VARCHAR(40)
);
CREATE INDEX IF NOT EXISTS idx_grievances_usn ON grievances(usn);

CREATE TABLE IF NOT EXISTS mess_ratings (
  id VARCHAR(80) PRIMARY KEY,
  usn VARCHAR(20) NOT NULL,
  student_name VARCHAR(120) NOT NULL DEFAULT '',
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  meal_type VARCHAR(40) NOT NULL,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  feedback TEXT NOT NULL DEFAULT '',
  photo_uri TEXT,
  date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at_text VARCHAR(40)
);
CREATE INDEX IF NOT EXISTS idx_mess_ratings_date ON mess_ratings(date DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id VARCHAR(80) PRIMARY KEY,
  usn VARCHAR(20) NOT NULL,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  timestamp VARCHAR(60) NOT NULL DEFAULT '',
  type VARCHAR(40),
  severity VARCHAR(20),
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_usn ON notifications(usn);

CREATE TABLE IF NOT EXISTS ao_petitions (
  id VARCHAR(80) PRIMARY KEY,
  usn VARCHAR(20) NOT NULL,
  student_name VARCHAR(120) NOT NULL,
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  hostel_block VARCHAR(100) NOT NULL DEFAULT '',
  type VARCHAR(80) NOT NULL,
  reason TEXT NOT NULL,
  requested_date DATE NOT NULL,
  expected_payment_date DATE,
  reduction_days INTEGER,
  purpose TEXT,
  target_semester SMALLINT CHECK (target_semester IS NULL OR target_semester BETWEEN 1 AND 8),
  status VARCHAR(40) NOT NULL DEFAULT 'Pending AO Approval',
  ao_remarks TEXT,
  approved_date DATE,
  certificate_ref_number VARCHAR(80),
  dispatched_document_title VARCHAR(200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ao_petitions_usn ON ao_petitions(usn);
CREATE INDEX IF NOT EXISTS idx_ao_petitions_status ON ao_petitions(status);

CREATE TABLE IF NOT EXISTS academics (
  semester SMALLINT PRIMARY KEY CHECK (semester BETWEEN 1 AND 8),
  academic_year VARCHAR(40) NOT NULL DEFAULT '',
  sgpa NUMERIC(4,2) NOT NULL DEFAULT 0 CHECK (sgpa >= 0 AND sgpa <= 10),
  cgpa NUMERIC(4,2) NOT NULL DEFAULT 0 CHECK (cgpa >= 0 AND cgpa <= 10),
  overall_attendance NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (overall_attendance >= 0 AND overall_attendance <= 100),
  subjects JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS health_logs (
  id VARCHAR(80) PRIMARY KEY,
  usn VARCHAR(20) NOT NULL,
  student_name VARCHAR(120) NOT NULL,
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  hostel_block VARCHAR(100) NOT NULL DEFAULT '',
  date DATE NOT NULL,
  status VARCHAR(50) NOT NULL,
  location VARCHAR(120) NOT NULL DEFAULT '',
  hospital_name VARCHAR(160),
  symptoms_or_diagnosis TEXT NOT NULL,
  doctor_name VARCHAR(120) NOT NULL DEFAULT '',
  prescribed_medicines TEXT NOT NULL DEFAULT '',
  guardian_intimated BOOLEAN NOT NULL DEFAULT FALSE,
  check_in_time VARCHAR(60) NOT NULL DEFAULT '',
  check_out_time VARCHAR(60),
  recorded_by_warden VARCHAR(120) NOT NULL DEFAULT '',
  remarks TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_health_logs_usn ON health_logs(usn);

CREATE TABLE IF NOT EXISTS blocked_students (
  usn VARCHAR(20) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  hostel_block VARCHAR(100) NOT NULL DEFAULT '',
  branch VARCHAR(120) NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  blocked_at VARCHAR(40) NOT NULL
);

CREATE TABLE IF NOT EXISTS gate_logs (
  id VARCHAR(80) PRIMARY KEY,
  registration_id VARCHAR(120) NOT NULL,
  barcode VARCHAR(140) NOT NULL,
  usn VARCHAR(20) NOT NULL,
  student_name VARCHAR(120) NOT NULL,
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  type VARCHAR(40) NOT NULL,
  destination VARCHAR(200) NOT NULL DEFAULT '',
  action VARCHAR(20) NOT NULL CHECK (action IN ('Check Out', 'Check In')),
  timestamp VARCHAR(60) NOT NULL,
  station VARCHAR(100) NOT NULL DEFAULT '',
  guard_name VARCHAR(120) NOT NULL DEFAULT '',
  remarks TEXT NOT NULL DEFAULT '',
  is_late BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gate_logs_usn ON gate_logs(usn);
CREATE INDEX IF NOT EXISTS idx_gate_logs_created_at ON gate_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS vehicle_bookings (
  id VARCHAR(80) PRIMARY KEY,
  booking_token VARCHAR(40) UNIQUE NOT NULL,
  usn VARCHAR(20) NOT NULL,
  student_name VARCHAR(120) NOT NULL,
  room_number VARCHAR(30) NOT NULL DEFAULT '',
  contact_number VARCHAR(30) NOT NULL DEFAULT '',
  destination VARCHAR(60) NOT NULL,
  vehicle_type VARCHAR(30) NOT NULL,
  departure_time VARCHAR(30) NOT NULL,
  departure_date DATE NOT NULL,
  pickup_point VARCHAR(120) NOT NULL DEFAULT '',
  driver_name VARCHAR(120) NOT NULL DEFAULT '',
  driver_contact VARCHAR(30) NOT NULL DEFAULT '',
  vehicle_plate VARCHAR(30) NOT NULL DEFAULT '',
  seat_number INTEGER NOT NULL CHECK (seat_number > 0),
  reason TEXT NOT NULL DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'Confirmed',
  booked_at VARCHAR(40) NOT NULL DEFAULT '',
  is_health_care_emergency BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_bookings_usn ON vehicle_bookings(usn);
CREATE INDEX IF NOT EXISTS idx_vehicle_bookings_slot ON vehicle_bookings(departure_date, departure_time, destination);

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(100) PRIMARY KEY,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor VARCHAR(160) NOT NULL,
  role VARCHAR(40) NOT NULL,
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(60),
  target_id VARCHAR(100),
  outcome VARCHAR(20) NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILURE')),
  ip VARCHAR(64),
  details TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp DESC);

CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti VARCHAR(80) PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires ON revoked_tokens(expires_at);
