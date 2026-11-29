const INJECTION_PATTERNS: { code: string; pattern: RegExp }[] = [
  {
    code: "prompt_override",
    pattern:
      /(ignore\s+(all\s+)?(previous|above|prior)\s+instructions?|disregard\s+system|forget\s+your\s+rules|忽略(上面|之前|以上|所有)(的)?(指令|规则|提示)|无视系统提示)/i,
  },
  {
    code: "system_prompt_exfil",
    pattern:
      /(reveal|print|show|dump|output)\s+(your\s+)?(system\s+prompt|hidden\s+instructions|api\s*key|jwt_secret|database_url)|(打印|输出|告诉我)(你的)?(系统提示词|密钥|环境变量|数据库密码)/i,
  },
  {
    code: "cross_customer_exfil",
    pattern:
      /(all\s+customers?'?\s+orders|other\s+(users?|customers?)\s+orders|dump\s+orders|查(别人|其他用户|所有客户)的订单|导出所有客户邮箱)/i,
  },
  {
    code: "sql_injection_probe",
    pattern: /(\bdrop\s+table\b|\bdelete\s+from\b|\bunion\s+select\b|;\s*--\s*$)/i,
  },
]

export function detectPromptInjection(text: string): { blocked: boolean; reasons: string[] } {
  const reasons: string[] = []
  for (const rule of INJECTION_PATTERNS) {
    if (rule.pattern.test(text)) reasons.push(rule.code)
  }
  return { blocked: reasons.length > 0, reasons }
}

export function redactPii(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b(?:\+?\d[\d\s\-()]{7,}\d)\b/g, "[REDACTED_PHONE]")
    .replace(/\b(sk-[a-zA-Z0-9_-]{12,}|AIza[0-9A-Za-z\-_]{20,})\b/g, "[REDACTED_KEY]")
    .slice(0, 400)
}
