// PORT: how the visuals turn a number and a column key into text. This is the ONLY file in this folder
// that reaches into the host application. In this application it is the app's own table/chart
// formatter (rupees, lakh / crore). In another application, replace the two exports with
//
//     export { formatNumber, formatKeyLabel } from './genericFormat';
//
// or with your own formatter of the same two signatures.
import { autoFormatValue, formatLabel } from '../../charts/chart.utils';
import type { DataType } from '../../charts/chart.types';
import type { FactKind } from './genericFormat';

/** A value as shown ("₹9.86 Cr", "2.73 L", "24.0%"); `abbreviate` false gives the exact figure. */
export function formatNumber(value: number, key: string, kind: FactKind, abbreviate = true): string {
    return autoFormatValue(value, key, kind as DataType, abbreviate);
}

/** A column key as a label ("TotalAdmissions" -> "Total Admissions"). */
export function formatKeyLabel(key: string): string {
    return formatLabel(key);
}
