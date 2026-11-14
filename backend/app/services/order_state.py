"""订单状态机 —— 参考成熟电商（Shopify/Magento）的双维度设计。

核心思想（区别于「单一状态链」）：
- 订单状态拆成两个正交维度：
  - payment_status（财务/支付）：待付款 → 已付款 → 部分退款 → 已退款 / 已取消
  - fulfillment_status（履约）：未履约 → 部分履约 → 已履约
- 退款是独立的 OrderRefund 实体（支持部分退款、多次退款），不是 order 的一个 status。
- 派生 status（兼容字段）由两个维度推导，便于前端展示。

为什么不用单链：
  真实电商普遍有「部分发货 + 部分退款」同时存在，单链枚举无法表达；
  且退款金额是连续量（可退 10 元中的 3 元），不是离散状态。
"""

# 支付状态
PAYMENT_PENDING = 1      # 待付款
PAYMENT_PAID = 2         # 已付款
PAYMENT_PARTIALLY_REFUNDED = 3  # 部分退款
PAYMENT_REFUNDED = 4     # 已退款
PAYMENT_CANCELLED = 5    # 已取消

# 履约状态
FULFILLMENT_UNFULFILLED = 1  # 未履约
FULFILLMENT_PARTIAL = 2      # 部分履约
FULFILLMENT_FULFILLED = 3    # 已履约

# 退款状态
REFUND_PROCESSING = 1  # 处理中
REFUND_SUCCEEDED = 2   # 已退款
REFUND_FAILED = 3      # 失败

PAYMENT_STATUS_NAMES = {
    PAYMENT_PENDING: "待付款",
    PAYMENT_PAID: "已付款",
    PAYMENT_PARTIALLY_REFUNDED: "部分退款",
    PAYMENT_REFUNDED: "已退款",
    PAYMENT_CANCELLED: "已取消",
}

FULFILLMENT_STATUS_NAMES = {
    FULFILLMENT_UNFULFILLED: "未履约",
    FULFILLMENT_PARTIAL: "部分履约",
    FULFILLMENT_FULFILLED: "已履约",
}

# 支付状态合法迁移
PAYMENT_TRANSITIONS: dict[int, set[int]] = {
    PAYMENT_PENDING: {PAYMENT_PAID, PAYMENT_CANCELLED},
    PAYMENT_PAID: {PAYMENT_PARTIALLY_REFUNDED, PAYMENT_REFUNDED},
    PAYMENT_PARTIALLY_REFUNDED: {PAYMENT_REFUNDED},
    PAYMENT_REFUNDED: set(),
    PAYMENT_CANCELLED: set(),
}

# 履约状态合法迁移
FULFILLMENT_TRANSITIONS: dict[int, set[int]] = {
    FULFILLMENT_UNFULFILLED: {FULFILLMENT_PARTIAL, FULFILLMENT_FULFILLED},
    FULFILLMENT_PARTIAL: {FULFILLMENT_FULFILLED},
    FULFILLMENT_FULFILLED: set(),
}


def can_payment_transition(from_status: int, to_status: int) -> bool:
    return to_status in PAYMENT_TRANSITIONS.get(from_status, set())


def can_fulfillment_transition(from_status: int, to_status: int) -> bool:
    return to_status in FULFILLMENT_TRANSITIONS.get(from_status, set())


def derive_status(payment_status: int, fulfillment_status: int) -> int:
    """派生总状态（兼容旧 status 字段）。

    约定：待付款=1 已付款=2 已发货=3 已完成=4 已取消=5 退款中=6 已退款=7
    """
    if payment_status == PAYMENT_CANCELLED:
        return 5
    if payment_status == PAYMENT_REFUNDED:
        return 7
    if payment_status == PAYMENT_PARTIALLY_REFUNDED:
        return 6
    if payment_status == PAYMENT_PENDING:
        return 1
    # 已付款
    if fulfillment_status == FULFILLMENT_FULFILLED:
        return 4  # 已完成
    if fulfillment_status == FULFILLMENT_PARTIAL:
        return 3  # 部分发货（近似"已发货"）
    return 2  # 已付款待发货


def payment_transition_error(from_status: int, to_status: int) -> str | None:
    if from_status == to_status:
        return "支付状态未变化"
    if not can_payment_transition(from_status, to_status):
        return (
            f"非法支付状态迁移: {PAYMENT_STATUS_NAMES.get(from_status, from_status)} "
            f"→ {PAYMENT_STATUS_NAMES.get(to_status, to_status)}"
        )
    return None


def fulfillment_transition_error(from_status: int, to_status: int) -> str | None:
    if from_status == to_status:
        return "履约状态未变化"
    if not can_fulfillment_transition(from_status, to_status):
        return (
            f"非法履约状态迁移: {FULFILLMENT_STATUS_NAMES.get(from_status, from_status)} "
            f"→ {FULFILLMENT_STATUS_NAMES.get(to_status, to_status)}"
        )
    return None
