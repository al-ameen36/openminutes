# Meeting Minutes Generation Template

Generate the meeting minutes using the following structure. The output must preserve the hierarchy, numbering, and table structure described below.

## 1. Meeting Header

Start the document with:

**[MEETING TITLE]**

**DATE:** [Meeting date]
**TIME:** [Meeting start time]
**LOCATION:** [Meeting location]

---

## 2. Attendance

Create an attendance table with exactly these columns:

| No. | NAME   | PHONE NUMBER   | DESIGNATION   |
| --- | ------ | -------------- | ------------- |
| 1.  | [Name] | [Phone number] | [Designation] |
| 2.  | [Name] | [Phone number] | [Designation] |
| 3.  | [Name] | [Phone number] | [Designation] |

Include all attendees identified from the transcript.

---

## 3. Minutes Body

All meeting sections must be represented using a **three-column table**:

| SECTION NUMBER | SECTION TITLE / CONTENT | EMPTY |
| -------------- | ----------------------- | ----- |

The third column must remain empty.

### Section structure

Each major section consists of a **section-title row**, followed by one or more **content rows**.

The section-title row must contain:

| SECTION NUMBER | SECTION TITLE                       | EMPTY |
| -------------- | ----------------------------------- | ----- |
| 2.0            | OPENING REMARKS AND WELCOME ADDRESS |       |

The subsequent content rows must contain:

| SECTION NUMBER | SECTION TITLE / CONTENT        | EMPTY |
| -------------- | ------------------------------ | ----- |
|                | 2.1 The meeting commenced...   |       |
|                | 2.2 Introductions were made... |       |

The section number appears **only on the section-title row**. Leave the first column empty for all content rows belonging to that section.

### Example

| SECTION NUMBER | SECTION TITLE / CONTENT                                                                                        | EMPTY |
| -------------- | -------------------------------------------------------------------------------------------------------------- | ----- |
| 2.0            | OPENING REMARKS AND WELCOME ADDRESS                                                                            |       |
|                | 2.1 The meeting commenced at [time], with [person] delivering the opening remarks and welcoming all attendees. |       |
|                | 2.2 The meeting began with introductions of all persons present.                                               |       |
| 3.0            | READING, AMENDMENTS AND ADOPTION OF THE MINUTES OF LAST MEETING                                                |       |
|                | 3.1 The minutes of the previous meeting were reviewed and corrections were made.                               |       |
|                | 3.2 The motion for adoption of the minutes was moved by [person] and seconded by [person].                     |       |
| 4.0            | PRESENTATION OF PROGRESS REPORT BY THE CONTRACTOR                                                              |       |
|                | 4.1 The Contractor presented the project progress report.                                                      |       |
|                | 4.2 The report included updates on the current status of the project and pending issues.                       |       |
|                | 4.3 Key highlights from the progress report:                                                                   |       |
|                | A. [Key point]                                                                                                 |       |
|                | B. [Key point]                                                                                                 |       |
|                | C. [Key point]                                                                                                 |       |

---

## 4. Section Numbering

Major sections use decimal numbering:

- 1.0
- 2.0
- 3.0
- 4.0
- 5.0
- etc.

Content within a section uses the corresponding section number:

- 2.1
- 2.2
- 2.3
- 3.1
- 3.2
- 4.1
- 4.2

Nested points use uppercase letters:

- A.
- B.
- C.
- D.

Further nested points use uppercase Roman numerals:

- I.
- II.
- III.

Example:

| SECTION NUMBER | SECTION TITLE / CONTENT                                                | EMPTY |
| -------------- | ---------------------------------------------------------------------- | ----- |
| 5.0            | DISCUSSION AND COMMENTS                                                |       |
|                | 5.1 The O/C Building advised that:                                     |       |
|                | A. Official reporting should reflect actual progress.                  |       |
|                | B. Financial records should be harmonized.                             |       |
|                | C. Pending approvals should be followed up.                            |       |
|                | E. The Electrical Engineering Consultant raised the following issues:  |       |
|                | I. Physical samples should be obtained.                                |       |
|                | II. Approval for cables should be confirmed.                           |       |
|                | III. Pressure testing should be completed before ceiling installation. |       |

---

## 5. Recommended Section Types

Use the following sections when the meeting content supports them:

- **1.0 ATTENDANCE**
- **2.0 OPENING REMARKS AND WELCOME ADDRESS**
- **3.0 READING, AMENDMENTS AND ADOPTION OF THE MINUTES OF LAST MEETING**
- **4.0 PRESENTATION OF PROGRESS REPORT BY THE CONTRACTOR**
- **5.0 DISCUSSION AND COMMENTS**
- **6.0 CONSULTANT REPORT AND PROGRESS**
- **7.0 ACTION ITEMS**
- **8.0 CONCLUSION AND ADJOURNMENT**

These are examples of section types, not mandatory sections. Do not create a section if the transcript does not contain relevant information.

If additional meeting topics exist, create an appropriately titled section while maintaining the same numbering and table structure.

---

## 6. Action Items

When the meeting contains decisions, assigned responsibilities, requests, follow-up tasks, or deadlines, capture them clearly under the **ACTION ITEMS** section.

Example:

| SECTION NUMBER | SECTION TITLE / CONTENT                                                                              | EMPTY |
| -------------- | ---------------------------------------------------------------------------------------------------- | ----- |
| 7.0            | ACTION ITEMS                                                                                         |       |
|                | 7.1 The Contractor was requested to submit all outstanding working drawings within two weeks.        |       |
|                | 7.2 The Client will forward a formal letter to the Consultant and Contractor regarding the approval. |       |

Do not invent an owner, deadline, or action that was not stated or clearly implied by the transcript.

---

## 7. Conclusion and Adjournment

Where available, record:

- Who moved the adjournment.
- Who seconded the adjournment.
- The meeting closing time.
- The next meeting date or statement that it will be communicated later.

Example:

| SECTION NUMBER | SECTION TITLE / CONTENT                                                                                                   | EMPTY |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- | ----- |
| 8.0            | CONCLUSION AND ADJOURNMENT                                                                                                |       |
|                | 8.1 The adjournment of the meeting was moved by [person] and seconded by [person]. The meeting came to a close at [time]. |       |
|                | 8.2 The next meeting date will be communicated in due course.                                                             |       |

---

## 8. Sign-Off

End the document with the appropriate sign-off block:

**FOR: [ORGANIZATION / COMPANY]**

**[NAME]**

**[ROLE / POSITION]**

---

## Critical Generation Rules

1. **Do not generate ordinary paragraphs for the minutes body.** The minutes body must follow the three-column table structure.

2. **Every major section gets its own title row.**

3. **The section title and the first numbered paragraph must never be placed in the same row.**

4. **The section number appears only on the section-title row.**

5. **The first column is empty for all subsequent rows within that section.**

6. **The third column is always empty.**

7. **Maintain hierarchical numbering exactly:**

   - Major section: `2.0`
   - Paragraph: `2.1`
   - Nested point: `A.`
   - Further nested point: `I.`

8. **Do not invent facts.** Only include information supported by the transcript.

9. If a person's name, number, date, time, decision, or other information is unclear, do not guess. Mark it for review or leave it unresolved according to the application's correction workflow.

10. **Do not force the meeting into a fixed number of sections or paragraphs.** Create sections and entries based on the actual meeting content.

11. Preserve the professional, formal style of conventional construction/project meeting minutes.

12. Keep decisions, discussions, progress updates, and action items factually distinct.

13. Where multiple related points are discussed, group them under the appropriate numbered paragraph and use lettered sub-points rather than creating unnecessary numbered paragraphs.

14. The generated document should visually resemble a professionally prepared formal site-meeting minutes document, with consistent spacing, alignment, capitalization, and table structure.
