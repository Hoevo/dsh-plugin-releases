---
name: form-catalog-sync
description: 将当前用户可访问的 table_xxx 表单映射同步到个人目录。用户要求同步或导出表单映射时使用。
---

# 更新 table_xxx 表单映射规则

通过 `form_catalog_sync` 从 QR 读取本人当前可访问的表单，并写入个人 `$DSH_HOME/data/form-tables.json`。

## 工作流

1. 用户要求同步或刷新时,直接调用 `form_catalog_sync({ dry_run: false })`(若用户仅想查看变化,传 `dry_run: true`)。
2. 汇报结果摘要，包括总条数、新增表单、移除条数和写入路径。表单明细查询实时校验权限。
