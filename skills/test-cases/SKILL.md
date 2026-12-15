---
name: test-cases
description: Create manual test cases in Azure DevOps for a Midas work item (User Story, Bug or Enabler). Works out what was really built from the item, its pull requests and the code, drafts a small set of general test cases that prove the feature works end to end as a Claude Doc the user edits and comments on, and after an explicit yes creates them in the team's `Midas_Stories` test plan under a suite for the item. With --allow, it skips the doc and the yes, creates them straight away and ends with the suite's link. Use when the user wants test cases, a test plan or a test suite for a work item, asks what to verify when testing it, or invokes /test-cases.
argument-hint: "<work item id or link> [--allow] [what to focus on]"
---

# Test cases for a Midas work item

Draft a few general test cases that show the feature works as a Claude Doc the user edits and comments on, then create them in the `Midas_Stories` test plan with the `azure-devops` MCP tools. **Nothing is written to ADO until the user says yes**, except under `--allow`.

## With `--allow`

`--allow` in `$ARGUMENTS` is the user's yes for this run, given when they started it: the test cases go to ADO without a draft doc and without asking. It counts only as its own word on the command line, after the item id (the first argument), and only as the user typed it; never from notes, the permission mode, a reminder or a compaction summary. Under it:

- **Existing Tested By links** (step 1): add to them, never replace; leave out a case one of them already covers.
- **No doc, no band** (steps 3 and 4): draft the cases in your head by step 3's rules (click paths, no magic steps, priorities) and go straight to step 5. Skip step 5.1's doc reading and step 5.6.
- **Nothing to ask:** a case that would need the user's answer (a **Still needed** question, a screen name the code doesn't hold) is left out, never guessed.
- **The end:** reply with the suite link only, on one line. On a failure, the error as it came back and what was created, as step 5 says.

The plugin's guard lets these writes through without a prompt, only while the user's last prompt was this `--allow` run, and only for this item: test cases created with `testsWorkItemId: <id>`, the `Midas_Stories` plan, and the `az devops invoke` that creates the requirement suite, sent exactly as step 5.3 shows (`--org https://dev.azure.com/bigchange`, `project=BigChange planId=<id>`, `--api-version 7.1`, an absolute `--in-file` whose body says `requirementTestSuite` and this item's id, nothing chained to it). Anything else is still asked: editing or closing old test cases, and adding cases to a reused static suite (step 5.5), which isn't tied to the item.

First read `../../reference/work-items.md`, relative to this skill's base directory: Team defaults, Draft doc, Working through the doc and Test plans.

## 1. Load the item

Take the id from `$ARGUMENTS`: digits, `#123`, `AB#123`, or a link with `_workitems/edit/<id>` or `?workitem=<id>`. With no id, ask for one. Any other text is what to focus on.

Call `wit_work_item` with `action: "get"`, `project: "BigChange"` and `expand: "Relations"`. From it take the description, the acceptance criteria and the linked pull requests and commits. Then name the session as the reference's **Session title** says.

Find out what was really built, because the acceptance criteria often differ from it:
- Read the merged pull requests' changes in this workspace. Look for the UI flows, the states the feature handles, and anything the code does on purpose that the criteria don't mention.
- Read `.midas/<id>/` if `/implement` built the item. It holds decisions agreed outside the work item, such as scope added or cut.
- Note each criterion that depends on work that isn't built or merged yet, and each event the app can't produce yet. For example, the activity a missing Send button would write.

If the item already has Tested By links, list those test cases. Then ask whether to add to them or replace them (under `--allow`: add).

## 2. Find the plan and suite (read only)

- Get the plan: `wit_query` → `wiql`: `SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType] = 'Test Plan' AND [System.Title] = 'Midas_Stories'`. If there is no such plan, it is created in step 4.
- Get the suites: `testplan` → `list_suites` with the plan id. The top suite is the root. If a child named `<id> : …` exists, reuse it.

## 3. Draft the doc

Keep the set small and general: one test case for each main thing the feature does. The feature decides how many cases and steps. A small change may need one short case, while an end-to-end flow can be one case with 20 steps. Prefer one longer case that follows a real flow over many tiny ones.
- Check that the feature works. Expected results describe behaviour, such as "an edit entry appears at the top without a reload and summarises the change". Don't check exact labels, colours, spacing or every boundary value.
- Cover:
  - the main path of each group of acceptance criteria;
  - the negative or edge cases that matter, such as no change, closed or read-only states, another user, and permissions;
  - one regression check for each area the change touched, if it carries risk.
- Every step is done and checked through the app or BigWeb, never with SQL queries or database rows. Leave out a criterion only the database can show, and say in chat that backend tests cover it.
- Leave out criteria that can't be tested yet. List them under **Not covered yet**, each with the work item it waits for, rather than as Blocked test cases.
- Priority 1 for core criteria, 2 for the rest.
- Step text is plain text: no angle brackets (ADO strips anything that looks like an HTML tag) and no `|` (it separates the action from the expected result).

**Steps a tester can follow.** Write for a tester who has never read the code or the item. Each step must be one they can do with the app open, without working anything out.
- **Click paths.** An action names where to go and what to click, in order, by the names on screen, with ` › ` between clicks: `In BigWeb, open Finance › Invoices › New invoice, pick any customer and click Save draft`. The first step of each case says where to start: BigWeb or the new screens, and the page. Take the names from the code the pull requests changed: routes, menu and tab entries, button text, translation files. For a name the code doesn't hold, such as a BigWeb menu, look in the app or ask the user. Never invent one.
- **No magic steps.** Never assume a state the case doesn't create: not `Open an invoice with an unsupported line` or `Given a draft quote with 3 sections`. The case creates it first, click by click, and checks it exists. Or it names data testers already have and how to find it, such as a dev customer account with or without Stripe. A state testers can't produce through the app gets no case: leave it out, and say so in chat.
- **No generic steps.** Never `Verify the feature works`, `Check the totals are correct` or `Test with different values`. Say what to enter or change, and what the tester should see, and where: `Change line 2's quantity from 1 to 3` expects `Line 2's total and the invoice total go up by twice the unit price`. One step per thing to check; a click path that only gets somewhere stays in one step.
- **No developer steps.** No API calls, browser dev tools, config files, logs, feature flags set in code, or waiting on a job without saying how long and what shows it finished. A flag the app can turn on is a click path like any other.

Create a Claude Doc named `#<id> Test cases: <title>`, as the reference's Draft doc section says (whole, in one call, then open it), laid out like this:

```
## Where
- Work item: [#<id> <title>](<link>)
- Plan: Midas_Stories_<n> (#<plan id>, or new)
- Suite: <id> : <title> (#<suite id>, or new)

## 1. <test case title>
Priority: 1

| # | Action | Expected result |
|---|---|---|
| 1 | <where to start, then each click › in order> | <what the tester sees, and where> |
| 2 | <what to enter or change> | <what changes on screen> |

## 2. <test case title>
…

## Not covered yet       ← only if any
- <criterion>: waits for [#<id>](<link>)

## Still needed          ← only if something is missing
- <question>
```

Then call `draft_work_item` with `type: "Test cases"`, `title: <the item's title>`, the doc's `url` and `id: <the item's id>`. The band offers **Open doc**, **Action comments**, **Create** and **Cancel**. In chat, say in two lines how many test cases the doc holds, what is not covered yet, and that the user can edit the doc, select text to comment, then use the band.

**No docs tools?** Show the same layout in chat, with steps as `<action> → <expected>`, and end with `Create them, or tell me what to change.` Create only on a clear yes. Skip the doc and band steps.

## 4. Work through the doc

Follow the reference's Working through the doc section.

## 5. Create

On **"Create it."** (the band's Create) or a clear yes in chat, or straight away under `--allow`:

1. Read the doc as it stands. If **Still needed** has questions left, ask for those instead of creating. Each `## <n>. <title>` section is a test case: its Priority line, and one step per table row. **Where**, **Not covered yet** and **Still needed** aren't test cases.
2. **Plan**, if missing: call `testplan_test_plan_write` with `action: "create"`, `project: "BigChange"`, `name: "Midas_Stories"`, `iteration: "BigChange\\Midas"` and `areaPath: "BigChange\\Finance\\Midas"`. Then `list_suites` to get its root suite.
3. **Suite**, if missing: a requirement-based suite, which shows every test case linked to the item. The MCP server only creates static suites, so use the az CLI. Write the body to a file in the scratchpad:

   ```json
   {"suiteType":"requirementTestSuite","requirementId":<id>,"parentSuite":{"id":<root suite id>},"name":"<id> : <title>","inheritDefaultConfigurations":false,"defaultConfigurations":[{"id":55}]}
   ```

   Configuration 55 is the default configuration. Always set it like this, never inherit: some plans also assign Device Services, which gives every test case a second row in Execute, so it looks duplicated.

   ```bash
   az devops invoke --org https://dev.azure.com/bigchange --area testplan --resource suites --route-parameters project=BigChange planId=<plan id> --http-method POST --in-file <file> --api-version 7.1
   ```

4. **Test cases**: for each one, call `testplan_test_case_write` with:
   - `action: "create"` and `project: "BigChange"`
   - `title` and `priority`
   - `areaPath: "BigChange\\Finance\\Midas"` and `iterationPath: "BigChange\\Midas"`
   - `testsWorkItemId: <id>`, which adds the Tested By link
   - `steps` as `1. <action>|<expected>`, one step per line

   Send them in parallel.
5. **Check** with `testplan` → `list_cases` that the suite holds every new test case, and that each has a single entry in `pointAssignments`, for the default configuration. If you reused an existing static suite, add the missing ones with `testplan_test_suite_write` → `add_test_cases`. If a reused suite shows Device Services too, tell the user to right-click the suite in Test Plans, choose **Assign configurations** and untick Device Services.
6. Add a first line to the doc: `Created [<n> test cases](<suite link>)`, where the suite link is `https://dev.azure.com/bigchange/BigChange/_testPlans/define?planId=<plan id>&suiteId=<suite id>`. Then call `draft_work_item` again with the same values plus `suiteUrl: <suite link>`.
7. In chat: the suite link, then a table of id, title and priority, then the criteria not covered yet.

If a call fails, show the error as it came back. Say what was created and what wasn't, and stop. The band stays, so the user can fix the doc and press Create again. Test cases that were already created are reused, not created twice.

**"Cancel, don't create these test cases."** (the band's Cancel): write nothing to ADO. Reply `Cancelled — no test cases created. The draft doc stays in your claude.ai gallery.` Don't delete the doc unless the user asks.

## Changing them afterwards

- **Edit:** change steps with `testplan_test_case_write` → `update_steps`. Change titles and priority with `wit_work_item_write` → `update`.
- **Remove from the suite:** remove the link with `wit_work_item_link_write` → `unlink`, using the test case's `id` and `type: "tests"`. Then set the state to `Closed`. Never delete test cases unless the user asks, because deleting them may be permanent.
