BEGIN;
CREATE TABLE IF NOT EXISTS myfy_alipay_live_trade (
  out_trade_no text PRIMARY KEY CHECK (out_trade_no ~ '^live_[0-9a-f]{32}$'),
  cart_id text NOT NULL, session_id text NOT NULL UNIQUE, channel_id text NOT NULL,
  country_code text NOT NULL, app_id text NOT NULL, seller_id text NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0), currency_code text NOT NULL,
  cny_amount numeric(12,2) NOT NULL CHECK (cny_amount > 0), exchange_rate numeric NOT NULL CHECK (exchange_rate > 0),
  trade_no text UNIQUE, order_id text UNIQUE, paid_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cart_id,channel_id,country_code,app_id,seller_id,amount,currency_code)
);
CREATE TABLE IF NOT EXISTS myfy_alipay_live_refund (
  request_id text PRIMARY KEY, out_trade_no text NOT NULL REFERENCES myfy_alipay_live_trade(out_trade_no),
  amount numeric NOT NULL CHECK (amount > 0), cny_amount numeric(12,2) NOT NULL CHECK (cny_amount > 0),
  cumulative_cny numeric(12,2) NOT NULL, confirmed boolean NOT NULL DEFAULT false
);
COMMIT;
