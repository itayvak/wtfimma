import { Fragment, useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogActions,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Divider,
  IconButton,
  Input,
  Popover,
  PopoverDescription,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
  Select,
  SelectItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  useSnackbar,
} from "anvilui";
import { api } from "@/lib/client";
import { plural } from "@/lib/format";
import type { RuleChanges, Tag } from "@/lib/tags";
import {
  isAmountCondition,
  TAG_CONDITION_AMOUNT_PATTERN,
  TAG_CONDITION_TEXT_MAX_LENGTH,
  TAG_CONDITION_TYPES,
  TAG_MAX_CONDITION_VALUES,
  TAG_MAX_CONDITIONS,
  TAG_MAX_RULES,
  type TagConditionType,
  type TagRule,
} from "@/lib/validation";

const CONDITION_LABELS: Record<TagConditionType, string> = {
  descriptionIncludes: "Description includes",
  descriptionEquals: "Description equals",
  amountAbove: "Amount above",
  amountBelow: "Amount below",
  amountEquals: "Amount equals",
};

// Rules, conditions and values being edited. The keys tell them apart, as they have no ids.
type EditedValue = { key: number; text: string };
type EditedCondition = { key: number; type: TagConditionType; values: EditedValue[] };
type EditedRule = { key: number; conditions: EditedCondition[] };

/** Rules to re-run, and what that would change for the tag and each of its sub-tags. */
type PlannedRun = { rules: TagRule[]; changes: RuleChanges[] };

/** Edit a tag's auto-tag rules, and re-run them on all transactions. */
export function TagRulesDialog({
  open,
  onClose,
  tag,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  tag: Tag | null;
  onSaved: (tag: Tag) => void;
}) {
  const snackbar = useSnackbar();
  const [rules, setRules] = useState<EditedRule[]>([]);
  const nextKey = useRef(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const [planning, setPlanning] = useState(false);
  // The confirmation's open state is separate from its contents, so they stay
  // right while it animates closed.
  const [planned, setPlanned] = useState<PlannedRun | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Changes when the dialog opens or closes, so late results are ignored.
  const session = useRef(0);

  useEffect(() => {
    session.current++;
    setPlanning(false);
    setConfirmOpen(false);
    if (!open) return;
    setRules(
      (tag?.rules ?? []).map(({ conditions }) => ({
        key: nextKey.current++,
        conditions: conditions.map(({ type, values }) => ({
          key: nextKey.current++,
          type,
          values: values.map((text) => ({ key: nextKey.current++, text })),
        })),
      })),
    );
    setError("");
    setLoading(false);
  }, [open]);

  const newValue = (): EditedValue => ({ key: nextKey.current++, text: "" });

  const newCondition = (): EditedCondition => ({
    key: nextKey.current++,
    type: "descriptionIncludes",
    values: [newValue()],
  });

  function addRule() {
    const rule = { key: nextKey.current++, conditions: [newCondition()] };
    setRules((list) => [...list, rule]);
  }

  /** Changes a rule's conditions. A rule left without any is deleted. */
  function editConditions(
    ruleKey: number,
    edit: (conditions: EditedCondition[]) => EditedCondition[],
  ) {
    setRules((list) =>
      list
        .map((rule) =>
          rule.key === ruleKey ? { ...rule, conditions: edit(rule.conditions) } : rule,
        )
        .filter((rule) => rule.conditions.length > 0),
    );
  }

  function editCondition(ruleKey: number, key: number, edit: (condition: EditedCondition) => EditedCondition) {
    editConditions(ruleKey, (conditions) =>
      conditions.map((condition) => (condition.key === key ? edit(condition) : condition)),
    );
  }

  function setType(ruleKey: number, key: number, type: TagConditionType) {
    editCondition(ruleKey, key, (condition) => ({
      ...condition,
      type,
      // Text doesn't make sense as an amount, or the other way around, and amounts have one value
      values:
        isAmountCondition(type) !== isAmountCondition(condition.type)
          ? [newValue()]
          : condition.values,
    }));
  }

  function editValues(
    ruleKey: number,
    key: number,
    edit: (values: EditedValue[]) => EditedValue[],
  ) {
    editCondition(ruleKey, key, (condition) => ({ ...condition, values: edit(condition.values) }));
  }

  const getRules = (): TagRule[] =>
    rules.map(({ conditions }) => ({
      conditions: conditions.map(({ type, values }) => ({ type, values: values.map((v) => v.text) })),
    }));

  /** Counts what re-running the rules would change, then asks to confirm it. */
  async function planRun() {
    if (!tag || !form.current?.reportValidity()) return;
    const current = session.current;
    // The confirmation is for exactly these rules, even if they're edited meanwhile.
    const rulesToRun = getRules();
    setError("");
    setPlanning(true);
    try {
      const { changes } = await api<{ changes: RuleChanges[] }>(`/api/tags/${tag.id}/rules`, "POST", {
        rules: rulesToRun,
        dryRun: true,
      });
      if (current !== session.current) return;
      setPlanned({ rules: rulesToRun, changes });
      setConfirmOpen(true);
    } catch (err) {
      if (current === session.current) setError((err as Error).message);
    } finally {
      if (current === session.current) setPlanning(false);
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tag) return;
    setError("");
    setLoading(true);
    try {
      const { tag: saved } = await api<{ tag: Tag }>(`/api/tags/${tag.id}/rules`, "PATCH", {
        rules: getRules(),
      });
      onSaved(saved);
      snackbar.show({ message: `Saved rules for ${saved.name}` });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup style={{ width: "min(640px, calc(100vw - 32px))", maxWidth: "none" }}>
        <form ref={form} onSubmit={onSubmit} className="form">
          <div className="dialog-heading">
            <div className="dialog-heading-text">
              <DialogTitle>Auto-tag rules for {tag?.name}</DialogTitle>
              <span className="dialog-subtitle">{plural(rules.length, "rule")}</span>
            </div>
            <Popover>
              <PopoverTrigger
                render={
                  <IconButton
                    icon="info"
                    aria-label="How auto-tag rules work"
                    fillType="text"
                    color="container"
                  />
                }
              />
              <PopoverPopup align="end" className="info-popup">
                <PopoverTitle render={<h3 />}>How auto-tag rules work</PopoverTitle>
                <PopoverDescription>
                  When you import transactions, new ones that match any of these rules get this
                  tag. To match a rule, a transaction has to match all of its conditions. A
                  description condition can have several texts, and matches if any of them does.
                  Upper and lower case don&apos;t matter.
                </PopoverDescription>
              </PopoverPopup>
            </Popover>
          </div>
          {rules.map((rule, i) => (
            <Fragment key={rule.key}>
              {i > 0 && <Divider label="OR" />}
              <div role="group" aria-label={`Rule ${i + 1}`} className="tag-rule">
                {rule.conditions.map((condition, j) => {
                  const isAmount = isAmountCondition(condition.type);
                  return (
                    <Fragment key={condition.key}>
                      {j > 0 && <span className="tag-rule-and">AND</span>}
                      <div
                        role="group"
                        aria-label={`Condition ${j + 1}`}
                        className="tag-condition"
                      >
                        <Select
                          label="Condition"
                          items={CONDITION_LABELS}
                          value={condition.type}
                          onValueChange={(type) => type && setType(rule.key, condition.key, type)}
                        >
                          {TAG_CONDITION_TYPES.map((type) => (
                            <SelectItem key={type} value={type}>
                              {CONDITION_LABELS[type]}
                            </SelectItem>
                          ))}
                        </Select>
                        <div className="tag-condition-values">
                          {condition.values.map((value, k) => (
                            <div key={value.key} className="tag-condition-value">
                              <Input
                                label={isAmount ? "Amount" : k === 0 ? "Text" : "Or"}
                                required
                                pattern={isAmount ? TAG_CONDITION_AMOUNT_PATTERN : undefined}
                                title={isAmount ? "A number like -45.50" : undefined}
                                maxLength={TAG_CONDITION_TEXT_MAX_LENGTH}
                                autoComplete="off"
                                value={value.text}
                                onValueChange={(text) =>
                                  editValues(rule.key, condition.key, (values) =>
                                    values.map((v) => (v.key === value.key ? { ...v, text } : v)),
                                  )
                                }
                              />
                              {condition.values.length > 1 && (
                                <IconButton
                                  icon="close"
                                  aria-label={`Remove text ${k + 1} of condition ${j + 1} of rule ${i + 1}`}
                                  size="small"
                                  fillType="text"
                                  color="container"
                                  onClick={() =>
                                    editValues(rule.key, condition.key, (values) =>
                                      values.filter((v) => v.key !== value.key),
                                    )
                                  }
                                />
                              )}
                            </div>
                          ))}
                          {!isAmount && condition.values.length < TAG_MAX_CONDITION_VALUES && (
                            <Button
                              fillType="text"
                              size="small"
                              startIcon="add"
                              aria-label={`Add another text to condition ${j + 1} of rule ${i + 1}`}
                              style={{ justifySelf: "start" }}
                              onClick={() => {
                                const value = newValue();
                                editValues(rule.key, condition.key, (values) => [...values, value]);
                              }}
                            >
                              Or
                            </Button>
                          )}
                        </div>
                        <IconButton
                          icon="delete"
                          aria-label={`Delete condition ${j + 1} of rule ${i + 1}`}
                          fillType="text"
                          color="container"
                          onClick={() =>
                            editConditions(rule.key, (conditions) =>
                              conditions.filter((c) => c.key !== condition.key),
                            )
                          }
                        />
                      </div>
                    </Fragment>
                  );
                })}
                {rule.conditions.length < TAG_MAX_CONDITIONS && (
                  <Button
                    fillType="text"
                    size="small"
                    startIcon="add"
                    style={{ justifySelf: "start" }}
                    onClick={() => {
                      const condition = newCondition();
                      editConditions(rule.key, (conditions) => [...conditions, condition]);
                    }}
                  >
                    Add condition
                  </Button>
                )}
              </div>
            </Fragment>
          ))}
          {rules.length < TAG_MAX_RULES && (
            <Button
              fillType="outlined"
              color="container"
              startIcon="add"
              style={{ justifySelf: "start" }}
              onClick={addRule}
            >
              {rules.length > 0 ? "Add rule" : "Add rule"}
            </Button>
          )}
          {error && (
            <Card color="error" role="alert">
              <CardContent>{error}</CardContent>
            </Card>
          )}
          <DialogActions style={{ flexWrap: "wrap" }}>
            <Button
              fillType="text"
              startIcon="sync"
              loading={planning}
              disabled={loading}
              onClick={planRun}
              style={{ marginInlineEnd: "auto" }}
            >
              Re-run on all transactions
            </Button>
            <DialogClose render={<Button fillType="text" />}>Cancel</DialogClose>
            <Button type="submit" loading={loading} disabled={planning}>
              Save
            </Button>
          </DialogActions>
        </form>

        {/* Nested inside the popup so it stacks on top of it */}
        <ConfirmRunDialog
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          tag={tag}
          planned={planned}
          onDone={(saved) => {
            onSaved(saved);
            setConfirmOpen(false);
            onClose();
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}

/** Shows what re-running the rules of a tag and its sub-tags will change, and does it once confirmed. */
function ConfirmRunDialog({
  open,
  onClose,
  tag,
  planned,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  tag: Tag | null;
  planned: PlannedRun | null;
  onDone: (tag: Tag) => void;
}) {
  const snackbar = useSnackbar();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setLoading(false);
  }, [open]);

  async function run() {
    if (!tag || !planned) return;
    setError("");
    setLoading(true);
    try {
      const result = await api<{ tag: Tag; changes: RuleChanges[] }>(`/api/tags/${tag.id}/rules`, "POST", {
        rules: planned.rules,
        dryRun: false,
      });
      const added = result.changes.reduce((sum, change) => sum + change.added, 0);
      const removed = result.changes.reduce((sum, change) => sum + change.removed, 0);
      snackbar.show({
        message: `Rules re-run: ${plural(added, "tag")} added to transactions, ${removed.toLocaleString()} removed`,
      });
      onDone(result.tag);
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  // The first one is the tag itself
  const subTagCount = planned ? planned.changes.length - 1 : 0;
  const changed = planned?.changes.filter(({ added, removed }) => added > 0 || removed > 0) ?? [];

  return (
    <Dialog
      open={open}
      // Stay open while it runs, so the result is never missed.
      onOpenChange={(next) => !next && !loading && onClose()}
    >
      <DialogPopup>
        <DialogTitle>Re-run rules on all transactions?</DialogTitle>
        {tag && planned && (
          <>
            <DialogDescription>
              This saves the rules for {tag.name} and applies them
              {subTagCount > 0 &&
                `, and the saved rules of its ${plural(subTagCount, "sub-tag")},`}{" "}
              to all your transactions, in every account. This can&apos;t be undone.
            </DialogDescription>
            {changed.length === 0 ? (
              <p>No transactions will change.</p>
            ) : (
              <>
                <Table className="data-table" aria-label="Transactions that will change">
                  <TableHead>
                    <TableRow>
                      <TableHeaderCell>Tag</TableHeaderCell>
                      <TableHeaderCell style={{ textAlign: "end" }}>Added to</TableHeaderCell>
                      <TableHeaderCell style={{ textAlign: "end" }}>Removed from</TableHeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {changed.map(({ tagId, name, added, removed }) => (
                      <TableRow key={tagId}>
                        <TableCell style={{ overflowWrap: "anywhere" }}>{name}</TableCell>
                        <TableCell className="cell-amount">{added.toLocaleString()}</TableCell>
                        <TableCell className="cell-amount">{removed.toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <ul className="rule-changes">
                  <li>
                    <strong>Added to</strong> transactions that match. If you removed a tag from any
                    of them yourself, it will be added again.
                  </li>
                  <li>
                    <strong>Removed from</strong> transactions that a rule added the tag to, but that
                    don&apos;t match any more. Tags you added yourself stay.
                  </li>
                </ul>
              </>
            )}
          </>
        )}
        {error && (
          <Card color="error" role="alert">
            <CardContent>{error}</CardContent>
          </Card>
        )}
        <DialogActions>
          <DialogClose render={<Button fillType="text" disabled={loading} />}>Cancel</DialogClose>
          <Button startIcon="sync" loading={loading} onClick={run}>
            Re-run rules
          </Button>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}
