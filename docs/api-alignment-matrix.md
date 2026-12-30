# Admin9 Web API 接入矩阵

Web 对接 [Admin9 API Laravel 1.0.0](https://github.com/admin9-labs/admin9-api-laravel/tree/6bc800ffc2ff262889dca2b7c32965439a110859)。CI 固定该提交的 `docs/admin-api.json`，本地可用 `ADMIN9_OPENAPI_PATH` 指向同版文档。37 条路径、63 个操作均有客户端封装，其中 7 项仅有 SDK。矩阵逐行给出请求方法、默认完整路径、操作 ID 和权限。客户端位置相对 `src/api/`。

## 请求与响应

- 后台默认前缀 `/api/admin`，使用管理员 Bearer 身份。公开设置走 `/api` 的独立客户端。导航由服务端过滤，按钮依据身份的 `permission_names` 判定。
- 成功为 HTTP 200，`success/code/message/data/request_id`。单体直接读 `data`，列表读数组，登录和设置按各自复合结构解析。删除、移动和改密等空成功响应按具体操作刷新。
- 分页使用 `page` 和 `page_size`（默认 15，最大 100），读取 `meta.page/page_size/total/has_more`。会员、文件及字典关键字使用 `keyword`，布尔值 false 与未选择分别处理。日志以 `created_at[]` 传两个 UTC 日期。目录、角色、权限、菜单集合不分页。
- 局部编辑使用 PATCH。授权数组传唯一正整数 ID。省略字段保留关系，主动清空才传 `[]`。旧角色独立授权接口与两条按 URL 写文件的接口已经移除。
- 失败检查 HTTP 状态、`message`、`errors`、`error_code` 和 `request_id`。普通 403 保留身份，停用账号按 `account_inactive` 处理。409 表示冲突，422 为校验失败。413 检查体积，429 和可重试的 503 读取可用的 `Retry-After`，跨域时需要服务端暴露响应头。

## 接入状态

### 认证

| 入口 | 方法与路径 | operationId | 客户端 | 权限 | 功能与边界 |
|---|---|---|---|---|---|
| 页面 | POST `/api/admin/auth/login` | `admin.auth.login` | `user.ts` | 匿名 | 登录表单，修复 API root 与结构化错误 |
| 页面 | POST `/api/admin/auth/refresh` | `admin.auth.refresh` | `user.ts` | Bearer 刷新 | single-flight，修复跨 generation 重放和 RBAC 同步 |
| 页面 | GET `/api/admin/auth/me` | `admin.auth.me` | `user.ts` | 管理员身份 | 当前管理员，瞬时 5xx 不再清有效会话 |
| 页面 | PUT `/api/admin/auth/password` | `admin.auth.password.update` | `user.ts` | 管理员身份 | 个人中心改密，成功后结束当前 generation |
| 页面 | POST `/api/admin/auth/logout` | `admin.auth.logout` | `user.ts` | 管理员身份 | 本地清理会话，远端注销未确认时单独提示 |

### 管理员、角色与权限

| 入口 | 方法与路径 | operationId | 客户端 | 权限 | 功能与边界 |
|---|---|---|---|---|---|
| 页面 | GET `/api/admin/users` | `admin.users.index` | `system/user.ts` | system.user.view | 管理员列表分页 |
| 页面 | POST `/api/admin/users` | `admin.users.store` | `system/user.ts` | system.user.create | 新增 Modal，成功刷新 |
| 页面 | GET `/api/admin/users/{user}` | `admin.users.show` | `system/user.ts` | system.user.view | 编辑加载详情 |
| 页面 | PATCH `/api/admin/users/{user}` | `admin.users.update` | `system/user.ts` | system.user.update | 编辑/状态，响应或列表刷新 |
| 页面 | DELETE `/api/admin/users/{user}` | `admin.users.destroy` | `system/user.ts` | system.user.delete | 删除后刷新，后端保护本人/最后管理员 |
| 页面 | PUT `/api/admin/users/{user}/password` | `admin.users.password.update` | `system/user.ts` | system.user.reset-password | 独立重置密码权限 |
| 页面 | PUT `/api/admin/users/{user}/roles` | `admin.users.roles.update` | `system/user.ts` | system.user.assign-role | 用 role_ids 整组替换，需要角色目录 |
| 页面 | GET `/api/admin/roles` | `admin.roles.index` | `system/role.ts` | system.role.view | 角色列表，整数 ID |
| 页面 | POST `/api/admin/roles` | `admin.roles.store` | `system/role.ts` | system.role.create | 新增角色，可传 permission_ids |
| 页面 | GET `/api/admin/roles/{role}` | `admin.roles.show` | `system/role.ts` | system.role.view | 编辑加载详情 |
| 页面 | PATCH `/api/admin/roles/{role}` | `admin.roles.update` | `system/role.ts` | system.role.update | 名称与 permission_ids 按需提交 |
| 页面 | DELETE `/api/admin/roles/{role}` | `admin.roles.destroy` | `system/role.ts` | system.role.delete | 删除后刷新，保留角色禁删 |
| 页面 | GET `/api/admin/permissions` | `admin.permissions.index` | `system/permission.ts` | system.permission.view | 权限列表及角色/菜单授权目录 |
| 页面 | POST `/api/admin/permissions` | `admin.permissions.store` | `system/permission.ts` | system.permission.create | 新增 Modal，成功刷新 |
| 页面 | GET `/api/admin/permissions/{permission}` | `admin.permissions.show` | `system/permission.ts` | system.permission.view | 编辑加载详情 |
| 页面 | PATCH `/api/admin/permissions/{permission}` | `admin.permissions.update` | `system/permission.ts` | system.permission.update | 编辑后刷新 |
| 页面 | DELETE `/api/admin/permissions/{permission}` | `admin.permissions.destroy` | `system/permission.ts` | system.permission.delete | 删除后刷新 |

### 会员

| 入口 | 方法与路径 | operationId | 客户端 | 权限 | 功能与边界 |
|---|---|---|---|---|---|
| 页面 | GET `/api/admin/members` | `admin.members.index` | `system/member.ts` | system.member.view | page、page_size、keyword、is_active |
| 页面 | POST `/api/admin/members` | `admin.members.store` | `system/member.ts` | system.member.create | 新增后刷新 |
| 页面 | GET `/api/admin/members/{member}` | `admin.members.show` | `system/member.ts` | system.member.view | 详情 Drawer |
| 页面 | PATCH `/api/admin/members/{member}` | `admin.members.update` | `system/member.ts` | system.member.update | 编辑后刷新 |
| 页面 | PUT `/api/admin/members/{member}/status` | `admin.members.update-status` | `system/member.ts` | system.member.status | 启停后刷新 |
| 页面 | PUT `/api/admin/members/{member}/password` | `admin.members.reset-password` | `system/member.ts` | system.member.reset-password | 重置后刷新 |
| 页面 | POST `/api/admin/members/{member}/invalidate-sessions` | `admin.members.invalidate-sessions` | `system/member.ts` | system.member.invalidate-sessions | 会话失效后刷新 |

### 菜单

| 入口 | 方法与路径 | operationId | 客户端 | 权限 | 功能与边界 |
|---|---|---|---|---|---|
| 页面 | GET `/api/admin/menus/tree` | `admin.menus.tree` | `user.ts` | 管理员身份 | 精简导航树，仅使用已注册的目录和页面 |
| 页面 | GET `/api/admin/menus` | `admin.menus.index` | `system/menu.ts` | system.menu.view | 平面目录按 parent_id 建树，从 permissions 派生名称与 ID |
| 页面 | POST `/api/admin/menus` | `admin.menus.store` | `system/menu.ts` | system.menu.create | 新增/子菜单，成功刷新 shell 菜单 |
| 仅 SDK | GET `/api/admin/menus/{menu}` | `admin.menus.show` | `system/menu.ts` | system.menu.view | 管理页使用列表中已有的完整资源 |
| 页面 | PATCH `/api/admin/menus/{menu}` | `admin.menus.update` | `system/menu.ts` | system.menu.update | 按需传 permission_ids，刷新管理页和导航 |
| 页面 | DELETE `/api/admin/menus/{menu}` | `admin.menus.destroy` | `system/menu.ts` | system.menu.delete | 删除后刷新 |

### 字典

| 入口 | 方法与路径 | operationId | 客户端 | 权限 | 功能与边界 |
|---|---|---|---|---|---|
| 页面 | GET `/api/admin/dictionary-types` | `admin.dictionary-types.index` | `system/dict.ts` | system.dictionary.view | 类型列表 |
| 页面 | POST `/api/admin/dictionary-types` | `admin.dictionary-types.store` | `system/dict.ts` | system.dictionary.create | 新增 Modal |
| 仅 SDK | GET `/api/admin/dictionary-types/{dictionaryType}` | `admin.dictionary-types.show` | `system/dict.ts` | system.dictionary.view | 编辑器直接使用列表记录 |
| 页面 | PATCH `/api/admin/dictionary-types/{dictionaryType}` | `admin.dictionary-types.update` | `system/dict.ts` | system.dictionary.update | 编辑后刷新 |
| 页面 | DELETE `/api/admin/dictionary-types/{dictionaryType}` | `admin.dictionary-types.destroy` | `system/dict.ts` | system.dictionary.delete | 删除后刷新 |
| 页面 | GET `/api/admin/dictionary-items` | `admin.dictionary-items.index` | `system/dict.ts` | system.dictionary.view | 选中类型后的字典项列表 |
| 页面 | POST `/api/admin/dictionary-items` | `admin.dictionary-items.store` | `system/dict.ts` | system.dictionary.create | 新增 Modal |
| 页面 | GET `/api/admin/dictionary-items/{dictionaryItem}` | `admin.dictionary-items.show` | `system/dict.ts` | system.dictionary.view | 编辑前读取详情。未修改元数据时省略 meta，显式清空时发送 null |
| 页面 | PATCH `/api/admin/dictionary-items/{dictionaryItem}` | `admin.dictionary-items.update` | `system/dict.ts` | system.dictionary.update | 编辑后刷新 |
| 页面 | DELETE `/api/admin/dictionary-items/{dictionaryItem}` | `admin.dictionary-items.destroy` | `system/dict.ts` | system.dictionary.delete | 删除后刷新 |

### 系统配置与受管设置

| 入口 | 方法与路径 | operationId | 客户端 | 权限 | 功能与边界 |
|---|---|---|---|---|---|
| 仅 SDK | GET `/api/admin/system-configs` | `admin.system-configs.index` | `system/config.ts` | system.config.view | 分页查询原始配置 |
| 仅 SDK | POST `/api/admin/system-configs` | `admin.system-configs.store` | `system/config.ts` | system.config.create | 创建普通配置，受管键冲突返回 409 |
| 仅 SDK | GET `/api/admin/system-configs/{systemConfig}` | `admin.system-configs.show` | `system/config.ts` | system.config.view | 读取单个配置资源 |
| 仅 SDK | PATCH `/api/admin/system-configs/{systemConfig}` | `admin.system-configs.update` | `system/config.ts` | system.config.update | 只改名称或排序时省略 value。非空值须传 type，JSON 字符串按标量编码。受管键冲突返回 409 |
| 仅 SDK | DELETE `/api/admin/system-configs/{systemConfig}` | `admin.system-configs.destroy` | `system/config.ts` | system.config.delete | 删除普通配置，受管键冲突返回 409 |
| 页面 | GET `/api/system-settings/public` | `system-settings.public` | `system/settings.ts` | 匿名 | 读取公开设置 |
| 页面 | GET `/api/admin/system-settings` | `admin.system-settings.show` | `system/settings.ts` | system.config.view | 基础/品牌表单，只读权限可查看 |
| 页面 | PUT `/api/admin/system-settings/basic` | `admin.system-settings.basic.update` | `system/settings.ts` | system.config.update | 保存响应回填并清 dirty，响应不再读取 path |
| 页面 | PUT `/api/admin/system-settings/branding` | `admin.system-settings.branding.update` | `system/settings.ts` | system.config.update | 四个品牌槽提交 URL 或 null |

### 文件与目录

| 入口 | 方法与路径 | operationId | 客户端 | 权限 | 功能与边界 |
|---|---|---|---|---|---|
| 页面 | GET `/api/admin/files` | `admin.files.index` | `system/files.ts` | system.file.view | 单类、多类均用 types[]，目录与未分组互斥 |
| 页面 | POST `/api/admin/files` | `admin.files.store` | `system/files.ts` | system.file.create | multipart 上传 file，可重复 allowed_types[]，从 data 读取资源 |
| 页面 | DELETE `/api/admin/files/{file}` | `admin.files.destroy` | `system/files.ts` | system.file.delete | 按 ID 删除，批量部分成功返回实际成功 ID |
| 页面 | GET `/api/admin/file-directories` | `admin.file-directories.index` | `system/files.ts` | system.file.view | 二级分组列表和筛选 |
| 页面 | POST `/api/admin/file-directories` | `admin.file-directories.store` | `system/files.ts` | system.file.create | 从 data 取得新目录 ID |
| 页面 | DELETE `/api/admin/file-directories/{fileDirectory}` | `admin.file-directories.destroy` | `system/files.ts` | system.file.delete | 只删除空分组 |
| 页面 | PATCH `/api/admin/files/{file}` | `admin.files.update` | `system/files.ts` | system.file.update | 数字文件 ID，directory_id 为 null 表示移出分组 |

File 限制：image JPG/JPEG/PNG/WEBP/GIF 5 MiB；document PDF/TXT/CSV 20 MiB；video MP4 100 MiB；
audio MP3/WAV 20 MiB；other ZIP 20 MiB。扩展名、检测 MIME 与结构仍由后端最终校验。

### 日志

| 入口 | 方法与路径 | operationId | 客户端 | 权限 | 功能与边界 |
|---|---|---|---|---|---|
| 页面 | GET `/api/admin/activity-logs` | `admin.activity-logs.index` | `system/log.ts` | system.activity-log.view | `/system/log` 操作日志 tab |
| 页面 | GET `/api/admin/login-logs` | `admin.login-logs.index` | `system/log.ts` | system.login-log.view | `/system/log` 登录日志 tab |

日志路由与菜单的两个权限使用 OR 语义；页面只挂载当前账号有权访问的 tab，不会请求另一个无权端点。

## 联调验证

用 `pnpm test:api-contract` 双向核对调用与矩阵，`pnpm openapi:check` 核对生成物，`pnpm test:unit` 覆盖客户端请求、身份、授权与错误分支。浏览器验收按页面验证首屏、筛选清空、受限角色、写入后回读和失败恢复。仅 SDK 项通过客户端与隔离 API 验证。

升级时按后端说明复核自定义角色的重置密码授权和历史菜单编码。历史品牌 URL 可展示、替换或清空。管理库文件时须取得真实数字 ID，外部 URL 不能作为文件标识。既有品牌路径迁移需在隔离备份上演练，回退应配对恢复数据与应用版本。
