import { Icon } from "@iconify/react";
import {
  VALUELESS_OPERATORS,
  conditionOperatorsFor,
} from "../../ReportsPage/custom/customReportModel";
import { BtnIcon, Input, SegmentField, Select, Switch } from "../AdminUi";
import s from "./ReportTemplatesAdmin.module.css";

/**
 * Éditeur « Afficher si » d'un champ ou d'une étape de modèle de rapport.
 * sources : champs placés avant l'élément ([{ field, section }]).
 */
export default function ReportConditionEditor({ visibleWhen, sources, onChange, copy, hint }) {
  const c = copy.admin.conditions;
  const enabled = Boolean(visibleWhen?.rules?.length);
  const byId = Object.fromEntries(sources.map((entry) => [entry.field.id, entry.field]));

  const firstRule = () => {
    const field = sources[sources.length - 1]?.field;
    if (!field) return null;
    const operator = conditionOperatorsFor(field.type)[0];
    return { fieldId: field.id, operator, value: defaultValue(field, operator) };
  };

  const defaultValue = (field, operator) => {
    if (VALUELESS_OPERATORS.has(operator)) return "";
    if (field?.type === "yesno") return "true";
    if (field?.options?.length) return field.options[0];
    return "";
  };

  const setRules = (rules) =>
    onChange(rules.length ? { match: visibleWhen?.match || "all", rules } : null);

  const updateRule = (index, patch) => {
    const rules = visibleWhen.rules.map((rule, i) => {
      if (i !== index) return rule;
      const next = { ...rule, ...patch };
      if (patch.fieldId) {
        const field = byId[patch.fieldId];
        const ops = conditionOperatorsFor(field?.type);
        if (!ops.includes(next.operator)) next.operator = ops[0];
        next.value = defaultValue(field, next.operator);
      } else if (patch.operator && VALUELESS_OPERATORS.has(patch.operator)) {
        next.value = "";
      }
      return next;
    });
    setRules(rules);
  };

  const renderValue = (rule, index) => {
    if (VALUELESS_OPERATORS.has(rule.operator)) return null;
    const field = byId[rule.fieldId];
    if (field?.type === "yesno") {
      return (
        <Select value={rule.value} onChange={(e) => updateRule(index, { value: e.target.value })}>
          <option value="true">{copy.common.yes}</option>
          <option value="false">{copy.common.no}</option>
        </Select>
      );
    }
    if (field?.options?.length) {
      return (
        <Select value={rule.value} onChange={(e) => updateRule(index, { value: e.target.value })}>
          {!field.options.includes(rule.value) ? <option value="">{c.choose}</option> : null}
          {field.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </Select>
      );
    }
    return (
      <Input
        value={rule.value}
        placeholder={c.value}
        type={field?.type === "number" || field?.type === "rating" ? "number" : "text"}
        onChange={(e) => updateRule(index, { value: e.target.value })}
      />
    );
  };

  return (
    <div className={s.conditionBox}>
      <div className={s.conditionHead}>
        <Icon icon="mdi:source-branch" aria-hidden />
        <strong>{c.title}</strong>
      </div>
      {sources.length === 0 ? (
        <p className={s.conditionHint}>{c.noSources}</p>
      ) : (
        <>
          <Switch
            checked={enabled}
            onChange={(checked) => {
              const rule = checked ? firstRule() : null;
              onChange(rule ? { match: "all", rules: [rule] } : null);
            }}
            label={c.toggle}
          />
          <p className={s.conditionHint}>{hint || c.hint}</p>
          {enabled ? (
            <>
              {visibleWhen.rules.length > 1 ? (
                <SegmentField
                  value={visibleWhen.match}
                  onChange={(match) => onChange({ ...visibleWhen, match })}
                  options={[
                    { value: "all", label: c.matchAll },
                    { value: "any", label: c.matchAny },
                  ]}
                />
              ) : null}
              <ul className={s.conditionRules}>
                {visibleWhen.rules.map((rule, index) => {
                  const field = byId[rule.fieldId];
                  return (
                    <li key={`${rule.fieldId}-${index}`} className={s.conditionRule}>
                      <div className={s.conditionRuleTop}>
                        <Select
                          value={rule.fieldId}
                          aria-label={c.field}
                          onChange={(e) => updateRule(index, { fieldId: e.target.value })}
                        >
                          {!field ? <option value={rule.fieldId}>{c.choose}</option> : null}
                          {sources.map(({ field: source, section }) => (
                            <option key={source.id} value={source.id}>
                              {section.title ? `${section.title} › ` : ""}
                              {source.label}
                            </option>
                          ))}
                        </Select>
                        <BtnIcon
                          icon="mdi:close"
                          variant="danger"
                          title={c.removeRule}
                          onClick={() => setRules(visibleWhen.rules.filter((_, i) => i !== index))}
                        />
                      </div>
                      <div className={s.conditionRuleBottom}>
                        <Select
                          value={rule.operator}
                          aria-label={c.operator}
                          onChange={(e) => updateRule(index, { operator: e.target.value })}
                        >
                          {conditionOperatorsFor(field?.type).map((operator) => (
                            <option key={operator} value={operator}>
                              {c.operators[operator]}
                            </option>
                          ))}
                        </Select>
                        {renderValue(rule, index)}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                className={s.conditionAdd}
                onClick={() => {
                  const rule = firstRule();
                  if (rule) setRules([...visibleWhen.rules, rule]);
                }}
              >
                <Icon icon="mdi:plus" aria-hidden />
                {c.addRule}
              </button>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
