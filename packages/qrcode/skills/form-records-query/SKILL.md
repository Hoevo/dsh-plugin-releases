---
name: form-records-query
description: 按日期、小区、分类、具体工作或 table_xxx 物理表名查询 QR 表单填写具体内容的规则。用户询问某天某项巡检/维保/会议/保洁表单具体填了什么、某项检查是否异常时使用。
---

# QR 表单填写内容查询规则

数据来自 `form_records` 工具。查询和列目录都按当前用户在 QR 的权限实时取数。

## 工作流

1. 若用户只说了小区/分类/具体工作(未给 `table_xxx`),可先调 `form_records({ action: "list_tables", project, category, work })` 核对对应的 `table_xxx` 表名(也可直接 `action: "query"`,插件命中唯一表时会自动带上 `table_name`)。
2. 若目标表单不在列表中，检查筛选条件和当前用户在 QR 的项目权限。
3. 调用 `form_records({ action: "query", date, date_to, project, category, work, table_name })` 获取填写明细。
4. 整理输出:
   - 标明查询日期、小区、分类、表单名及对应表名(`table_xxx`)、记录总数。
   - 按条展示:提交时间(转北京时间 `MM-DD HH:mm`)、点位、填报人、核心填写字段(`label: value`)。
   - 若字段包含异常项(如 checklist 异常、备注有故障描述),优先高亮列出。
   - 照片/图片类字段(URL 数组)简要注明"含 N 张照片",不必刷屏输出长链接,除非用户明确要图片链接。
