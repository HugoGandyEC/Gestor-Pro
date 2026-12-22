-- ============================================================================
-- FIRE GESTÃO — Schema Oficial MySQL 8+ (InnoDB / utf8mb4)
-- Execute na VPS (opcional — o servidor Node também cria as tabelas automaticamente):
--   mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS fire_gestao CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
--   mysql -u root -p fire_gestao < database/schema.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS clients (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  name VARCHAR(255) NOT NULL DEFAULT '',
  document VARCHAR(64) DEFAULT '',
  phone VARCHAR(64) DEFAULT '',
  email VARCHAR(255) DEFAULT '',
  customer_type VARCHAR(32) DEFAULT 'varejo',
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_clients_name (name),
  INDEX idx_clients_document (document)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS suppliers (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  name VARCHAR(255) NOT NULL DEFAULT '',
  document VARCHAR(64) DEFAULT '',
  phone VARCHAR(64) DEFAULT '',
  email VARCHAR(255) DEFAULT '',
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_suppliers_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  code VARCHAR(120) DEFAULT '',
  barcode VARCHAR(120) DEFAULT '',
  name VARCHAR(255) NOT NULL DEFAULT '',
  category VARCHAR(120) DEFAULT '',
  current_stock DECIMAL(14,4) NOT NULL DEFAULT 0,
  cost_price DECIMAL(14,2) NOT NULL DEFAULT 0,
  retail_price DECIMAL(14,2) NOT NULL DEFAULT 0,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_products_name (name),
  INDEX idx_products_barcode (barcode),
  INDEX idx_products_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stock_movements (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  product_id VARCHAR(120) DEFAULT '',
  product_name VARCHAR(255) DEFAULT '',
  movement_type VARCHAR(64) DEFAULT '',
  quantity DECIMAL(14,4) NOT NULL DEFAULT 0,
  date_ref VARCHAR(32) DEFAULT '',
  reference_doc VARCHAR(120) DEFAULT '',
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_stock_movements_product (product_id),
  INDEX idx_stock_movements_date (date_ref)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS service_orders (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  code VARCHAR(64) DEFAULT '',
  client_id VARCHAR(120) DEFAULT '',
  client_name VARCHAR(255) DEFAULT '',
  employee_id VARCHAR(120) DEFAULT '',
  status VARCHAR(64) DEFAULT '',
  payment_status VARCHAR(32) DEFAULT 'pendente',
  open_date VARCHAR(32) DEFAULT '',
  completion_date VARCHAR(32) DEFAULT '',
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_service_orders_code (code),
  INDEX idx_service_orders_client (client_id),
  INDEX idx_service_orders_status (status),
  INDEX idx_service_orders_open_date (open_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS direct_sales (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  code VARCHAR(64) DEFAULT '',
  client_id VARCHAR(120) DEFAULT '',
  client_name VARCHAR(255) DEFAULT '',
  employee_id VARCHAR(120) DEFAULT '',
  status VARCHAR(32) DEFAULT 'ativa',
  payment_status VARCHAR(32) DEFAULT 'pendente',
  sale_date VARCHAR(32) DEFAULT '',
  total DECIMAL(14,2) NOT NULL DEFAULT 0,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_direct_sales_code (code),
  INDEX idx_direct_sales_date (sale_date),
  INDEX idx_direct_sales_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cash_sessions (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  code VARCHAR(64) DEFAULT '',
  terminal_name VARCHAR(120) DEFAULT '',
  status VARCHAR(32) DEFAULT 'aberto',
  opened_at VARCHAR(64) DEFAULT '',
  closed_at VARCHAR(64) DEFAULT '',
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_cash_sessions_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cash_movements (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  session_id VARCHAR(120) DEFAULT '',
  movement_type VARCHAR(64) DEFAULT '',
  source_type VARCHAR(32) DEFAULT '',
  source_id VARCHAR(120) DEFAULT '',
  gross_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  created_at_iso VARCHAR(64) DEFAULT '',
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_cash_movements_session (session_id),
  INDEX idx_cash_movements_source (source_type, source_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_receipts (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  receipt_number VARCHAR(64) DEFAULT '',
  source_type VARCHAR(32) DEFAULT '',
  source_id VARCHAR(120) DEFAULT '',
  client_id VARCHAR(120) DEFAULT '',
  amount_paid DECIMAL(14,2) NOT NULL DEFAULT 0,
  created_at_iso VARCHAR(64) DEFAULT '',
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_payment_receipts_source (source_type, source_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS general_expenses (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  description VARCHAR(255) DEFAULT '',
  category VARCHAR(120) DEFAULT '',
  cost DECIMAL(14,2) NOT NULL DEFAULT 0,
  date_ref VARCHAR(32) DEFAULT '',
  due_date VARCHAR(32) DEFAULT '',
  is_paid TINYINT(1) NOT NULL DEFAULT 0,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_general_expenses_date (date_ref),
  INDEX idx_general_expenses_paid (is_paid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS employees (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  name VARCHAR(255) NOT NULL DEFAULT '',
  role VARCHAR(120) DEFAULT '',
  email VARCHAR(255) DEFAULT '',
  active TINYINT(1) NOT NULL DEFAULT 1,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_employees_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vehicles (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  plate VARCHAR(32) DEFAULT '',
  model VARCHAR(120) DEFAULT '',
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vehicle_maintenances (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  vehicle_id VARCHAR(120) DEFAULT '',
  date_ref VARCHAR(32) DEFAULT '',
  cost DECIMAL(14,2) NOT NULL DEFAULT 0,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_vehicle_maintenances_vehicle (vehicle_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS appointments (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  title VARCHAR(255) DEFAULT '',
  start_date VARCHAR(32) DEFAULT '',
  status VARCHAR(64) DEFAULT '',
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_appointments_date (start_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_state_store (
  state_key VARCHAR(120) NOT NULL PRIMARY KEY,
  payload JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auth_users (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  username VARCHAR(120) NOT NULL UNIQUE,
  email VARCHAR(255) DEFAULT '',
  name VARCHAR(255) NOT NULL DEFAULT '',
  role VARCHAR(32) NOT NULL DEFAULT 'colaborador',
  active TINYINT(1) NOT NULL DEFAULT 1,
  password_hash VARCHAR(255) DEFAULT '',
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
