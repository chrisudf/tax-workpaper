# 报税底稿（tax-workpaper）

帮澳洲居民自己整理报税材料的网页工具：拖进 PDF，自动读数，对账，最后给出一张 myTax 填写表。免费，在本人浏览器里运行，没有服务器。

不是注册税务代理，不提供税务意见，不替人申报。

## 能做什么（V0）

1. **基本情况**：财年（2025–26、2026–27），一个人或夫妻两人
2. **上传文件**：自动识别收入证明、私人医保单、中介报表、贷款对账单、市政费、物业费、水费、保险、折旧报告
3. **核对**：贷款用途、产权比例、维修还是资产、手动补充
4. **工作支出和其他**：在家办公固定费率、设备折旧、super、ESS 等
5. **对账**：缺哪期账单、哪里重复、贷款断档、转贷多借、旧欠款
6. **结果**：每人退或补多少、myTax 填写表（CSV / 打印）、凭证包（zip）

不支持：ABN / contractor、公司、信托、BAS、逐笔资本利得、HELP 还款、卖房、年中换税务身份、家庭 Medicare levy 减免。遇到这些会明说，不会默默算错。

能自动读的版式：ATO Income statement、Brisbane City Council、Urban Utilities、QBS 式 levy notice、PropertyMe 式年度汇总、流水式 owner statement、St.George / ANZ / 中国银行（澳洲）贷款、Allianz 续保通知、Koste 折旧报告、标准私保税单。其他版式手动填。

## 隐私

- 构建后的页面带 CSP，`connect-src 'self'`：浏览器会拦住发往其他网站的请求。
- TFN 在文字提取之后、解析之前打码：标签所在行和后面两行的 9 位号码，以及别处带空格、通过校验位的号码（写明是账号、贷款号、保单号的行除外）。进度文件只存读出来的数字和文件名，不存原文。
- **真实税务文件不能进仓库**。测试只用虚构数据（`tests/fixtures.ts`），本地验收脚本放 `private/`（已忽略）。

## 开发

```sh
npm ci
npm run dev      # http://127.0.0.1:8181
npm test
npm run build    # 类型检查 + 打包到 dist/
node scripts/read.ts <PDF 或文件夹>   # 看解析器从真实文件读到什么
node scripts/dump.ts <PDF 或文件夹> <输出文件夹>   # 看逐行文字，写新解析器时用
```

```
src/pdf/       PDF → 按阅读顺序排好的文字行（浏览器和 Node 共用）
src/parsers/   文字行 → 结构化单据；加总对不上就拒收，不猜
src/engine/    规则（按财年）、贷款、物业、个人、对账，全是纯函数
src/ui/        六个步骤
```

每年要更新 `src/engine/rules.ts`：税率、Medicare 门槛、医保附加税门槛、私保 rebate、在家办公费率。每个数字都要对照文件里链接的 ATO 页面。
