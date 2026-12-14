# REVIEW TOKEN CONTROL — kiểm soát token khi review module

> Chuyển NGUYÊN VĂN từ cuối `.claude/skills/project-analysis/SKILL.md` (khối "CODE REVIEW TOKEN CONTROL", Rule 01→10) ngày 2026-12-14 để skill gọn hơn. Chỉ áp dụng khi **review module / review toàn cục**; task code thường không cần đọc file này. `SKILL.md` §6 trỏ tới đây.

---

## Rule 01

Không đọc toàn bộ repository cho một module review.

## Rule 02

Mỗi review chỉ được đọc:

1. CLAUDE.md
2. PROJECT_MEMORY
3. Relevant historical analysis
4. Relevant previous module review
5. Direct source dependencies

## Rule 03

Không đọc các module không liên quan.

## Rule 04

Không đọc lại historical analysis nếu module review trước đã cung cấp đủ context.

## Rule 05

Không copy toàn bộ source code vào review document.

## Rule 06

Không lặp lại finding đã tồn tại.

## Rule 07

Global review ưu tiên đọc review documents thay vì đọc lại source.

## Rule 08

Khi context vượt mức cần thiết:
STOP
→ summarize
→ update SESSION_HANDOFF
→ continue in new session.

## Rule 09

Một session nên tập trung vào một module hoặc một task.

## Rule 10

Source verification chỉ thực hiện khi cần xác nhận finding.
