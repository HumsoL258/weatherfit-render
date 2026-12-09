衣境 WeatherFit Render 联网部署包

用途

把衣境网页和 Android 联网版使用的 API 部署到 Render Web Service。Render 会
分配固定的 *.onrender.com 地址和受信任的 HTTPS 证书。无需购买独立域名。
手机只连接 HTTPS。Render 在平台代理处终止 TLS，再转发到 Node 应用端口。

部署

1. 解压 ZIP，把解压目录里的文件放在一个有权连接到 Render 的私有 Git 仓库
   根目录。确认根目录能看到 render.yaml、package.json 和 server 文件夹。
2. 在 Render 控制台选择 New → Blueprint，连接该仓库。先审核费用与地区。
   Blueprint 预设了新加坡、Starter 计算实例和 1 GB 持久盘，均可按需调整；
   Starter 和持久盘属于付费资源。保持单实例，衣境使用本地 SQLite。
3. Render 提示时，在控制台填 SMTP_URL 和 SMTP_FROM。SMTP_URL 使用邮箱
   服务商提供的 smtps://用户名:密码@主机:465，或者支持 STARTTLS 的
   smtp://用户名:密码@主机:587。用户名或密码含 @、# 等特殊字符时进行
   URL 编码。AUTH_CODE_SECRET 由 Render 自动生成。凭证只填控制台。
4. 部署就绪后，从 Render 控制台复制实际的 HTTPS 地址。启动程序会自动使用
   平台的 RENDER_EXTERNAL_URL。保留 Render 提供的地址访问，不需要手填
   PUBLIC_ORIGIN。服务启动时会自动应用数据库迁移。
5. 先用手机移动网络打开该地址和 /api/auth/status。JSON 应显示 email 为
   true，表示服务已启用邮箱登录。随后实际收取一次验证码、登录、加载实时
   天气并上传测试衣物照片。单看状态接口无法确认邮件能送达。
6. 打开衣境 Android 联网版的「服务地址」填平台分配的 HTTPS 地址。地址只
   包含协议和主机名，例如 https://your-service.onrender.com，不加路径。
   使用同一测试邮箱登录，核对网页与手机的衣橱。打包时可把该地址设为
   Android 工程的 weatherfitService 属性，供首次启动使用。

运行和数据

Render 使用 Node.js 24，执行 npm ci --omit=dev 和 npm run start:render。
健康检查为 /api/auth/status，SQLite 数据库和上传的私有图片保存在
/opt/weatherfit-data。新建部署从空库开始。需要保留既有账号或衣橱数据时，
另行做数据迁移。备份时一起保留 SQLite 和 objects 目录。

本包含 Web/API 源码、迁移、素材来源、测试与部署配置。已签名的 Android
安装包独立发放。联网 AI 换装与三维重建还需要配对的 GPU 工作进程及模型
权重。若评审涉及这些功能，应在上线后另行联调。

本机复验

安装 Node.js 24 后运行 npm ci --omit=dev、npm test。直接运行 npm start
可在 http://localhost:4174 核对本机入口，未配置 SMTP 时邮箱登录为关闭。
.env.standalone.example 是本机配置模板。部署至 Render 时使用控制台环境变量。

Render 参考

Web Service  https://render.com/docs/web-services
Blueprint    https://render.com/docs/blueprint-spec
持久磁盘     https://render.com/docs/disks
