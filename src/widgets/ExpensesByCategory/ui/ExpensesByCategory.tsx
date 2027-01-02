import { Label, Pie, PieChart, Sector, Tooltip } from 'recharts';
import type { CabinetExpenseCategory } from '@/features/CabinetOverview/model/useCabinetData';
import './ExpensesByCategory.css';

type ExpensesByCategoryProps = {
  categories: CabinetExpenseCategory[];
};

const formatCurrency = (value: number, currency: string) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(value);

export const ExpensesByCategory = ({ categories }: ExpensesByCategoryProps) => {
  const totalExpenses = categories.reduce((total, category) => total + category.value, 0);
  const currency = categories[0]?.currency ?? 'RUB';

  return (
    <>
      <h4>Расходы по категориям · {currency}</h4>
      {categories.length === 0 ? (
        <p>За выбранный период расходов пока нет.</p>
      ) : (
        <div className="category-pie-content">
          <div className="category-pie-chart-container">
            <PieChart responsive className="category-pie-chart">
              <Pie
                data={categories}
                dataKey="value"
                nameKey="name"
                outerRadius="85%"
                innerRadius="55%"
                paddingAngle={1}
                isAnimationActive={false}
                shape={(props) => {
                  const { index, ...sectorProps } = props;
                  const category = categories[index % categories.length];
                  return <Sector {...sectorProps} fill={category.color} />;
                }}
              ></Pie>
              <Tooltip
                trigger="click"
                cursor={false}
                formatter={(value) => [formatCurrency(Number(value), currency), 'Сумма']}
                contentStyle={{
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  boxShadow: '0 8px 24px rgb(16 30 39 / 12%)',
                }}
              />
              <Label
                position="center"
                content={({ x = 0, y = 0 }) => (
                  <g textAnchor="middle">
                    <text
                      x={Number(x)}
                      y={Number(y)}
                      fill="#101e27"
                      fontSize="1em"
                      fontWeight={800}
                    >
                      {formatCurrency(totalExpenses, currency)}
                    </text>
                    <text x={Number(x)} y={Number(y) + 12} fill="#6b7280" fontSize="0.8em">
                      всего
                    </text>
                  </g>
                )}
              />
            </PieChart>
          </div>
          <div className="category-pie-legend">
            {categories.map(({ name, value, color }) => (
              <div className="category-pie-legend__item" key={name}>
                <span
                  className="category-pie-legend__marker"
                  aria-hidden="true"
                  style={{ backgroundColor: color }}
                />
                <p>{name}</p>
                <b>{formatCurrency(value, currency)}</b>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
