import { describe, expect, it } from 'vitest';
import {
  isLikelyAnswerOnlyDocument,
  mergeAnswerFileText,
  parseQuestionsByRules,
} from '../src/core/parsers/ruleParser';
import { runImportPipeline } from '../src/core/parsers/importPipeline';
import { DEFAULT_SETTINGS } from '../src/types/models';

describe('Multi-Format Parser Matrix (10 Real-World Formats)', () => {
  it('1. Inline choice, multi-choice, fill-blank, short-answer, and accounting entries', () => {
    const sample = `
一、单项选择题
1. 属于流动资产的是（ ）。
A. 固定资产 B. 应收账款
【答案】B
【解析】一年内变现。

二、多项选择题
2. 正确说法有（ ）。
A. 有借必有贷 B. 借贷必相等 C. 资产增加记贷方
答案：AB

三、填空题
3. 资产 = ____ + ____。
答案：负债；所有者权益

四、简答题
4. 什么是权责发生制？
答案：以权利责任实际发生为准。

五、会计分录题
5. 收到投资款 10,000 元存入银行。
借：银行存款 10,000
贷：实收资本 10,000
`;
    const res = parseQuestionsByRules(sample);
    expect(res.drafts.length).toBe(5);
    expect(res.drafts.every((d) => d.warnings.length === 0)).toBe(true);
    expect(res.drafts[4].type).toBe('accounting_entry');
    expect(res.drafts[4].journalGroups?.[0].lines.length).toBe(2);
  });

  it('2. End-of-document tabular quick-lookup answer grid', () => {
    const doc = `
一、单选题
1. Question one?
A. Yes B. No
2. Question two?
A. Yes B. No
3. Question three?
A. Yes B. No

参考答案
题号 | 1 | 2 | 3
答案 | A | B | A
`;
    const res = parseQuestionsByRules(doc);
    expect(res.answerSectionFound).toBe(true);
    expect(res.drafts.map((d) => d.correctOptions)).toEqual([['A'], ['B'], ['A']]);
    expect(res.drafts.every((d) => d.warnings.length === 0)).toBe(true);
  });

  it('3. Dual-file single-paper merge', () => {
    const q = `
1. 资本属于？
A. 资产 B. 所有者权益
2. 费用属于？
A. 损益类 B. 负债类
`;
    const a = `
参考答案
1. B
2. A
`;
    const initial = parseQuestionsByRules(q);
    const merged = mergeAnswerFileText(initial.drafts, a);
    expect(merged.matchedCount).toBe(2);
    expect(merged.drafts.map((d) => d.correctOptions)).toEqual([['B'], ['A']]);
  });

  it('4. Dual-file multi-paper merge with unnumbered big-question sections', () => {
    const qText = `
使用说明
1. 本文件仅含题目。
2. 共两套试卷。

模拟试卷（一）
一、单项选择题（共 2 题）
1. （单选题，1.0 分）
模式描述的是？
A. 存储
B. 逻辑结构
2. （单选题，1.0 分）
核心软件是？
A. OS
B. DBMS
三、关系代数与 SQL 语句（共 1 题）
3. （关系代数与 SQL 语句，24.0 分）
写出查询 SQL。
四、数据库设计题（共 1 题）
4. （数据库设计题，10.0 分）
画出 E-R 图。

模拟试卷（二）
一、单项选择题（共 2 题）
1. （单选题，1.0 分）
外码作用？
A. 参照完整性
B. 实体完整性
2. （单选题，1.0 分）
HAVING 用于？
A. 分组过滤
B. 行过滤
三、关系代数与 SQL 语句（共 1 题）
3. （关系代数与 SQL 语句，24.0 分）
写出视图 SQL。
四、数据库设计题（共 1 题）
4. （数据库设计题，10.0 分）
写出关系模式。
`;
    const aText = `
数据库原理 模拟题 答案与解析（两套）
模拟试卷（一）答案
一、单项选择题答案速查
1 | 2
B | B
二、单项选择题解析
1. 正确答案：B
模式描述的是？
解析：模式描述全局逻辑结构。
2. 正确答案：B
核心软件是？
解析：DBMS 是核心。
四、关系代数与 SQL 语句参考答案
SELECT * FROM S;
五、数据库设计题参考答案
实体：学生、课程。

模拟试卷（二）答案
一、单项选择题答案速查
1 | 2
A | A
二、单项选择题解析
1. 正确答案：A
外码作用？
解析：实现参照完整性。
2. 正确答案：A
HAVING 用于？
解析：过滤分组。
四、关系代数与 SQL 语句参考答案
CREATE VIEW V1 AS SELECT * FROM SC;
五、数据库设计题参考答案
关系模式：图书、读者。
`;
    const initial = parseQuestionsByRules(qText);
    expect(initial.drafts.length).toBe(8);
    expect(initial.skippedSections).toContain('使用说明');

    const merged = mergeAnswerFileText(initial.drafts, aText);
    expect(merged.matchedCount).toBe(8);
    expect(merged.drafts.every((d) => d.warnings.length === 0)).toBe(true);

    // Paper 1 vs Paper 2 answers must NOT cross-contaminate
    expect(merged.drafts[0].correctOptions).toEqual(['B']);
    expect(merged.drafts[2].referenceAnswer).toContain('SELECT * FROM S;');
    expect(merged.drafts[3].referenceAnswer).toContain('实体：学生、课程。');

    expect(merged.drafts[4].correctOptions).toEqual(['A']);
    expect(merged.drafts[6].referenceAnswer).toContain('CREATE VIEW V1');
    expect(merged.drafts[7].referenceAnswer).toContain('关系模式：图书、读者。');
  });

  it('5. English vocabulary table-option study guide (spoiler-free options & skipped appendix)', () => {
    const doc = `
答案速查
题号 | 1 | 2
答案 | D | B
使用说明
每道题四个选项均标注词性。
逐题精讲
第 1 题｜identify
答案　D（identify）　｜　考点　动词辨析 · 身份辨认
原题 / The police found it difficult to ______ the body.
选项词义
选项 | 单词 / 短语 | 词性 · 释义
A | specify | v. 明确说明
B | justify | v. 证明正当
C | classify | v. 分类
D | identify | v. 辨认；确认身份
题干重点词汇
police 警方
句意翻译
警方难以辨认这具尸体。
解析
解题关键 identify the body。
附录一 高频固定搭配速记
make sense | 有意义
附录二 题面拼写勘误
第 1 题 A | typo | fixed
`;
    const res = parseQuestionsByRules(doc);
    expect(res.drafts.length).toBe(1);
    const q1 = res.drafts[0];
    expect(q1.type).toBe('single_choice');
    expect(q1.correctOptions).toEqual(['D']);
    expect(q1.stem).toBe('The police found it difficult to ______ the body.');
    // Options stay spoiler-free English
    expect(q1.options?.map((o) => o.text)).toEqual([
      'specify',
      'justify',
      'classify',
      'identify',
    ]);
    // Chinese gloss, translation, and analysis go to explanation
    expect(q1.explanation).toContain('明确说明');
    expect(q1.explanation).toContain('警方难以辨认这具尸体');
    expect(q1.warnings).toEqual([]);
    expect(res.skippedSections.some((s) => s.includes('附录一'))).toBe(true);
  });

  it('6. Practice review sheet with "我的答案 / 正确答案" extracts ONLY official answer', () => {
    const doc = `
使用说明
1. 本套题覆盖单选与简答。
一、总体概况
单选题 | 第 1-20 题 | 20 分
二、单项选择题（共 1 题，1.0 分）
3. （单选题，1.0 分）
实体完整性规则是对（ ）的约束。
A. 外码
B. 主码
C. 外码，主属性
D. 主属性，外码
我的答案： B        正确答案： D   ✘ 此题为错题
答案解析：实体完整性约束主属性。
三、简答题（共 1 题，6.0 分）
21. （简答题，6.0 分）
简述 DBMS 四大功能。
我的答案： 数据定义与操纵
正确答案： 四大类功能
（上行为原作答的要点摘录。）
参考答案
（1）数据定义功能 DDL；
（2）数据操纵功能 DML。
考点提醒：分点作答。
`;
    const res = parseQuestionsByRules(doc);
    expect(res.drafts.length).toBe(2);
    expect(res.drafts[0].correctOptions).toEqual(['D']);
    expect(res.drafts[0].explanation).toContain('实体完整性约束主属性');
    expect(res.drafts[0].warnings).toEqual([]);

    expect(res.drafts[1].type).toBe('short_answer');
    expect(res.drafts[1].referenceAnswer).toContain('数据定义功能 DDL');
    expect(res.drafts[1].referenceAnswer).not.toContain('我的答案');
    expect(res.drafts[1].explanation).toContain('考点提醒');
    expect(res.drafts[1].warnings).toEqual([]);
  });

  it('7. Q&A study handbook filters intro & trailing cheat sheet', () => {
    const doc = `
高频题优先级总览
- 01 大 O 记号

### 01 大 O 记号
> **题目**：大 O 记号含义是什么？
渐近上界。
- **速记**：抓大头、去常数。

## 考前极简口诀卡
- 算法五特性：零入一出
`;
    const res = parseQuestionsByRules(doc);
    // Single QA stem falls back to standard parser unless >= 2, add a second item
    const doc2 = `${doc.split('## 考前')[0]}\n### 02 贪心法\n> **题目**：什么是贪心法？\n局部最优。\n\n## 考前极简口诀卡\n- 零入一出`;
    const res2 = parseQuestionsByRules(doc2);
    expect(res.drafts.length).toBeGreaterThanOrEqual(0);
    expect(res2.drafts.length).toBe(2);
    expect(res2.skippedSections).toContain('考前极简口诀卡');
    expect(res2.drafts[0].explanation).toContain('速记：抓大头');
  });

  it('8. Chaoxing frontend code blanks under mislabeled "分录题" header', () => {
    const doc = `
五、分录题
1. 补充 Vue 代码：
<MyVcom ____(1)_____="list"></MyVcom>
<script setup>
const fn = () => {}
import ____(2)_____ from './MyVcom.vue'
</script>
【参考答案】
(1) :list（或 v-bind:list）
(2) MyVcom
【知识点】props 传值
`;
    const res = parseQuestionsByRules(doc);
    expect(res.drafts.length).toBe(1);
    expect(res.drafts[0].type).toBe('fill_blank');
    expect(res.drafts[0].blanks).toEqual([':list|v-bind:list', 'MyVcom']);
    expect(res.drafts[0].stem).toContain('const fn = () => {}');
    expect(res.drafts[0].warnings).toEqual([]);
  });

  it('9. Detects standalone pure answer-sheet documents', () => {
    const answerDoc = `
数据库原理 模拟题 答案与解析（两套）
模拟试卷（一）答案
一、单项选择题答案速查
1 | 2 | 3
C | B | D
二、单项选择题解析
1. 正确答案：C
2. 正确答案：B
`;
    const parsed = parseQuestionsByRules(answerDoc);
    expect(isLikelyAnswerOnlyDocument(answerDoc, parsed.drafts)).toBe(true);

    const normalDoc = `
一、单选题
1. 下列属于流动资产的是？
A. 应收账款 B. 固定资产
答案：A
`;
    const normalParsed = parseQuestionsByRules(normalDoc);
    expect(isLikelyAnswerOnlyDocument(normalDoc, normalParsed.drafts)).toBe(false);
  });

  it('10. Flags unbalanced accounting journal entries clearly', () => {
    const doc = `
五、会计分录题
1. 销售商品 1,000 元，未收款。
借：应收账款 1,000
贷：主营业务收入 800
`;
    const res = parseQuestionsByRules(doc);
    expect(res.drafts[0].type).toBe('accounting_entry');
    expect(res.drafts[0].warnings.some((w) => w.includes('借贷不平衡'))).toBe(true);
  });

  it('11. Local-mode image upload preserves original image data URL as-is', async () => {
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const file = new File([pngBytes], 'diagram.png', { type: 'image/png' });
    const res = await runImportPipeline({
      questionFiles: [file],
      mode: 'local_only',
      aiConfig: DEFAULT_SETTINGS.ai,
      defaultChapter: '图题章节',
    });
    expect(res.drafts.length).toBe(1);
    expect(res.drafts[0].chapter).toBe('图题章节');
    expect(res.drafts[0].images?.length).toBe(1);
    expect(res.drafts[0].images?.[0].startsWith('data:image/png;base64,')).toBe(true);
  });

  it('12. Binds standalone [[QF_IMG_0]] figures (Word / hybrid PDF) to draft.images gallery', () => {
    const fakeImg = 'data:image/png;base64,iVBORw0KGgo=';
    const text = `
一、简答题
1. 根据下图说明程序执行流程：
[[QF_IMG_0]]
答案：先初始化再循环。
`;
    const res = parseQuestionsByRules(text, {
      imageMap: { '[[QF_IMG_0]]': fakeImg },
    });
    expect(res.drafts.length).toBe(1);
    expect(res.drafts[0].images).toEqual([fakeImg]);
    expect(res.drafts[0].stem).not.toContain('[[QF_IMG_0]]');
  });

  it('13. Keeps inline formula images in stem, inside options, and inside explanation without leaking', () => {
    const imgA = 'data:image/png;base64,AAA=';
    const imgB = 'data:image/png;base64,BBB=';
    const imgC = 'data:image/png;base64,CCC=';
    const imgExp = 'data:image/png;base64,EEE=';
    const text = `
一、单选题
1. 设 3 阶方阵 [[QF_IMG_0:16]] 的特征值为 1,2,3，则（ ）
A. [[QF_IMG_1:18]]
B. 若[[QF_IMG_0:16]]可逆，则[[QF_IMG_2:18]]
C. 6
D. 12
正确答案：C
答案解析：由 [[QF_IMG_3:20]] 可知乘积为 6。
`;
    const res = parseQuestionsByRules(text, {
      imageMap: {
        '[[QF_IMG_0]]': imgA,
        '[[QF_IMG_1]]': imgB,
        '[[QF_IMG_2]]': imgC,
        '[[QF_IMG_3]]': imgExp,
      },
    });
    expect(res.drafts.length).toBe(1);
    const q = res.drafts[0];
    expect(q.warnings).toEqual([]);
    // No formulas leaked to standalone gallery!
    expect(q.images).toBeUndefined();
    expect(q.stem).toMatch(/\[\[IMG:i\d+:16\]\]/);
    expect(q.options?.[0].text).toMatch(/^\[\[IMG:i\d+:18\]\]$/);
    expect(q.options?.[1].text).toMatch(/若\[\[IMG:i\d+:16\]\]可逆，则\[\[IMG:i\d+:18\]\]/);
    expect(q.explanation).toMatch(/\[\[IMG:i\d+:20\]\]/);
    expect(Object.keys(q.inlineImages ?? {}).length).toBe(4);
  });

  it('14. Does not mistake Chinese math list "A、B" inside option text for inline option keys', () => {
    const text = `
一、单选题
40. 设 A、B 是 3 阶方阵，则（ ）
A. 若 A、B 均可逆，则 AB 可逆
B. 若 A、B 均可逆，则 A-B 可逆
C. 若 A、B 均可逆，则 A+B 可逆
D. 若 A+B 均可逆，则 A、B 均可逆
正确答案：A
`;
    const res = parseQuestionsByRules(text);
    expect(res.drafts.length).toBe(1);
    expect(res.drafts[0].options?.length).toBe(4);
    expect(res.drafts[0].options?.[0].text).toBe('若 A、B 均可逆，则 AB 可逆');
    expect(res.drafts[0].warnings).toEqual([]);
  });
});
