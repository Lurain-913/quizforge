import { describe, expect, it } from 'vitest';
import {
  mergeAnswerFileText,
  parseQuestionsByRules,
} from '../src/core/parsers/ruleParser';

describe('Local Rule Parser', () => {
  it('parses inline single/multiple choice, fill blank, short answer, and accounting entries', () => {
    const sample = `
第一章 会计综合练习
一、单项选择题
1. 下列属于流动资产的是（ ）。
A. 固定资产 B. 应收账款 C. 无形资产 D. 商誉
答案：B
解析：应收账款一年内变现。

二、多项选择题
1. 借贷记账法的要点包括（ ）。
A. 有借必有贷
B. 借贷必相等
C. 资产增加记贷方
答案：AB

三、填空题
1. 资产 = ______ + ______。
答案：负债；所有者权益

四、简答题
1. 什么是权责发生制？
答案：以权利和责任的实际发生为标准确认收入和费用。

五、会计分录题
1. 销售商品 10,000 元，增值税 1,300 元，款项未收。
借：应收账款——乙公司 11,300
贷：主营业务收入 10,000
贷：应交税费——应交增值税(销项税额) 1,300
`;
    const res = parseQuestionsByRules(sample);
    expect(res.drafts.length).toBe(5);

    const [q1, q2, q3, q4, q5] = res.drafts;
    expect(q1.type).toBe('single_choice');
    expect(q1.options?.length).toBe(4);
    expect(q1.correctOptions).toEqual(['B']);
    expect(q1.explanation).toContain('应收账款');

    expect(q2.type).toBe('multiple_choice');
    expect(q2.correctOptions).toEqual(['A', 'B']);

    expect(q3.type).toBe('fill_blank');
    expect(q3.stem).toContain('{{blank}}');
    expect(q3.blanks).toEqual(['负债', '所有者权益']);

    expect(q4.type).toBe('short_answer');
    expect(q4.referenceAnswer).toContain('权利和责任');

    expect(q5.type).toBe('accounting_entry');
    expect(q5.journalGroups?.[0].lines.length).toBe(3);
    expect(q5.warnings.length).toBe(0);
  });

  it('pairs end-of-document answer keys automatically', () => {
    const doc = `
一、单选题
1. HTML 的全称是什么？
A. 超文本标记语言 B. 脚本语言
2. CSS 主要用于？
A. 数据库 B. 样式表现

参考答案
一、单选题
1. A 解析：HyperText Markup Language
2. B
`;
    const res = parseQuestionsByRules(doc);
    expect(res.answerSectionFound).toBe(true);
    expect(res.drafts.length).toBe(2);
    expect(res.drafts[0].correctOptions).toEqual(['A']);
    expect(res.drafts[0].explanation).toContain('HyperText');
    expect(res.drafts[1].correctOptions).toEqual(['B']);
    expect(res.drafts[0].warnings).toEqual([]);
  });

  it('merges dual-file question and answer texts', () => {
    const questionFile = `
1. 下列属于负债的是？
A. 现金 B. 应付账款
2. 下列属于收入的是？
A. 主营业务收入 B. 管理费用
`;
    const answerFile = `
参考答案
1. B
2. A
`;
    const initial = parseQuestionsByRules(questionFile);
    expect(initial.drafts[0].warnings).toContain('缺少参考答案');

    const merged = mergeAnswerFileText(initial.drafts, answerFile);
    expect(merged.matchedCount).toBe(2);
    expect(merged.drafts[0].correctOptions).toEqual(['B']);
    expect(merged.drafts[1].correctOptions).toEqual(['A']);
    expect(merged.drafts[0].warnings).toEqual([]);
  });

  it('parses bracketed 【答案】/【解析】 without colon', () => {
    const doc = `
一、单选题：
1、马克思主义诞生于（    ）。
A、十九世纪70年代     B、十七世纪60年代
C、十八世纪90年代     D、十九世纪40年代
【答案】D
【解析】1848年《共产党宣言》发表标志着马克思主义诞生。
`;
    const res = parseQuestionsByRules(doc);
    expect(res.drafts.length).toBe(1);
    expect(res.drafts[0].correctOptions).toEqual(['D']);
    expect(res.drafts[0].explanation).toContain('1848');
    expect(res.drafts[0].warnings).toEqual([]);
  });

  it('keeps sub-items (1)/(2) inside primary numbered questions and routes metadata to explanation', () => {
    const doc = `
一、单选题
1. 下列关于 Vue 的说法正确的是（ ）。
A. 渐进式框架
B. 数据库
【正确答案】A
【知识点】Vue 定位
【难易程度】简单
【解析】Vue 是渐进式前端框架。

二、判断题
2. const 用于声明常量。
A. 对
B. 错
【正确答案】A（对）
【知识点】const 声明

三、计算题
3. 编写 JS 代码：
(1) 定义一个数组；
(2) 控制台打印。
[[QF_IMG_0]]
【参考答案】
let arr = [1, 2];
console.log(arr);
【知识点】数组
【解析】注意语法。

五、分录题
4. 补充 Vue 组件代码：
<MyVcom ____(1)_____="fathlist"></MyVcom>
<script setup>
const fn = () => {}
import ____(2)_____ from './MyVcom.vue'
</script>
【参考答案】
(1) :sonlist（或 v-bind:sonlist）
(2) MyVcom
【知识点】props 传值
`;
    const fakeImg = 'data:image/png;base64,AAA=';
    const res = parseQuestionsByRules(doc, { imageMap: { '[[QF_IMG_0]]': fakeImg } });
    expect(res.drafts.length).toBe(4);

    // Single choice with metadata moved to explanation
    expect(res.drafts[0].type).toBe('single_choice');
    expect(res.drafts[0].correctOptions).toEqual(['A']);
    expect(res.drafts[0].explanation).toContain('【知识点】Vue 定位');
    expect(res.drafts[0].explanation).toContain('【难易程度】简单');
    expect(res.drafts[0].warnings).toEqual([]);

    // True/False recognized cleanly
    expect(res.drafts[1].type).toBe('single_choice');
    expect(res.drafts[1].correctOptions).toEqual(['A']);
    expect(res.drafts[1].warnings).toEqual([]);

    // Sub-items kept in stem, image attached, metadata out of referenceAnswer
    expect(res.drafts[2].type).toBe('short_answer');
    expect(res.drafts[2].stem).toContain('(1) 定义一个数组');
    expect(res.drafts[2].stem).toContain('(2) 控制台打印');
    expect(res.drafts[2].stem).not.toContain('[[QF_IMG_0]]');
    expect(res.drafts[2].images).toEqual([fakeImg]);
    expect(res.drafts[2].referenceAnswer).not.toContain('【知识点】');
    expect(res.drafts[2].explanation).toContain('【知识点】数组');
    expect(res.drafts[2].warnings).toEqual([]);

    // Mislabeled "分录题" with Vue code blanks reclassified to fill_blank with synonyms & preserved ()
    expect(res.drafts[3].type).toBe('fill_blank');
    expect(res.drafts[3].stem).toContain('const fn = () => {}');
    expect((res.drafts[3].stem.match(/\{\{blank\}\}/g) ?? []).length).toBe(2);
    expect(res.drafts[3].blanks).toEqual([':sonlist|v-bind:sonlist', 'MyVcom']);
    expect(res.drafts[3].warnings).toEqual([]);
  });

  it('parses Q&A study handbooks (plain & Markdown) while skipping intro and trailer cheat sheets', () => {
    const md = `
# 算法期末简答题背诵手册

## 高频题优先级总览
- 07 算法与基本特性

---

### 01 大 O 记号（出现 1 次）
> **题目**：大 O 记号代表什么意思？为什么使用？
- **含义**：渐近上界。
1. 第一点
2. 第二点
- **速记**：抓大头、去常数。

---

### 02 贪心法（出现 2 次）
> **题目**：什么是贪心法？
每一步选局部最优。

## 考前极简口诀卡
- 算法五特性：零入一出
`;
    const res = parseQuestionsByRules(md);
    expect(res.drafts.length).toBe(2);
    expect(res.skippedSections).toContain('前言/总览区');
    expect(res.skippedSections).toContain('考前极简口诀卡');

    expect(res.drafts[0].type).toBe('short_answer');
    expect(res.drafts[0].numberLabel).toBe('1');
    expect(res.drafts[0].stem).toContain('大 O 记号');
    expect(res.drafts[0].referenceAnswer).toContain('1. 第一点');
    expect(res.drafts[0].referenceAnswer).toContain('2. 第二点');
    expect(res.drafts[0].explanation).toContain('速记：抓大头');
    expect(res.drafts[0].warnings).toEqual([]);

    expect(res.drafts[1].numberLabel).toBe('2');
    expect(res.drafts[1].referenceAnswer).not.toContain('考前极简口诀卡');
    expect(res.drafts[1].warnings).toEqual([]);
  });
});
