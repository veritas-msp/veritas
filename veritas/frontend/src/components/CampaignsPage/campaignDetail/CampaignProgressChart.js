import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAppFormatters, useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { formatRate } from "../campaignModel";

const AXIS_TICK = { fill: "var(--msp-muted)", fontSize: 12 };
const TOOLTIP_STYLE = {
  background: "var(--msp-surface)",
  border: "1px solid var(--msp-border-light)",
  borderRadius: 8,
  fontSize: 12,
  boxShadow: "var(--msp-shadow-sm)",
};

/**
 * Courbe de progression : taux comptes (série 1), taux administrateurs (série 2) et
 * rythme prévu (pointillés, encre secondaire). Une seule échelle : 0–100 %.
 */
export default function CampaignProgressChart({ data, target, labels, height = 260 }) {
  const { formatDate } = useAppFormatters();
  const locale = useAppLocale();
  const dateLocale = locale === "en" ? "en-GB" : "fr-FR";
  const hasAdmins = data.some((point) => point.adminRate != null);
  const hasPlan = data.some((point) => point.planned != null);
  const tick = (value) =>
    new Date(value).toLocaleDateString(dateLocale, { day: "2-digit", month: "short" });
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 12, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--msp-border-light)" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={tick}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            minTickGap={32}
          />
          <YAxis
            width={44}
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            tickFormatter={(value) => `${value} %`}
          />
          <Tooltip
            labelFormatter={(value) => formatDate(value)}
            formatter={(value, name) => [formatRate(value, 1), name]}
            contentStyle={TOOLTIP_STYLE}
            labelStyle={{ color: "var(--msp-text)", fontWeight: 600 }}
            itemStyle={{ color: "var(--msp-text)" }}
            cursor={{ stroke: "var(--msp-border-light)", strokeWidth: 1 }}
          />
          <Legend
            iconType="plainline"
            wrapperStyle={{ fontSize: 12 }}
            formatter={(value) => <span style={{ color: "var(--msp-text)" }}>{value}</span>}
          />
          {target != null ? (
            <ReferenceLine
              y={target}
              stroke="var(--msp-muted)"
              strokeDasharray="2 4"
              ifOverflow="extendDomain"
              label={{
                value: `${labels.target} ${target} %`,
                position: "insideTopLeft",
                fill: "var(--msp-muted)",
                fontSize: 11,
              }}
            />
          ) : null}
          {hasPlan ? (
            <Line
              dataKey="planned"
              name={labels.planned}
              type="linear"
              stroke="var(--msp-muted)"
              strokeDasharray="5 5"
              strokeWidth={1.5}
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
          ) : null}
          <Line
            dataKey="rate"
            name={labels.users}
            type="monotone"
            stroke="var(--id-series-1)"
            strokeWidth={2}
            dot={data.length < 12 ? { r: 3, strokeWidth: 0, fill: "var(--id-series-1)" } : false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--msp-surface)" }}
            isAnimationActive={false}
            connectNulls
          />
          {hasAdmins ? (
            <Line
              dataKey="adminRate"
              name={labels.admins}
              type="monotone"
              stroke="var(--id-series-2)"
              strokeWidth={2}
              dot={data.length < 12 ? { r: 3, strokeWidth: 0, fill: "var(--id-series-2)" } : false}
              activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--msp-surface)" }}
              isAnimationActive={false}
              connectNulls
            />
          ) : null}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
