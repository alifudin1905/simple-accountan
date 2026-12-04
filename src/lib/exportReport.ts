import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

export interface ExportColumn {
  header: string;
  key: string;
  align?: 'left' | 'right' | 'center';
  format?: (value: unknown, row: Record<string, unknown>) => string | number;
}

export interface ExportMeta {
  title: string;
  subtitle?: string;
  companyName?: string;
  companyAddress?: string;
  filenameBase: string;
  landscape?: boolean;
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r;]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function resolveRows(columns: ExportColumn[], rows: Array<Record<string, unknown>>) {
  return rows.map((row) =>
    columns.map((col) => {
      const raw = row[col.key];
      return col.format ? col.format(raw, row) : raw ?? '';
    })
  );
}

export function exportReportCsv(
  columns: ExportColumn[],
  rows: Array<Record<string, unknown>>,
  meta: ExportMeta
): void {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(',');
  const dataLines = resolveRows(columns, rows).map((cells) =>
    cells.map((cell) => escapeCsvCell(cell)).join(',')
  );
  const csvContent = '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${meta.filenameBase}.csv`);
}

export function exportReportXlsx(
  columns: ExportColumn[],
  rows: Array<Record<string, unknown>>,
  meta: ExportMeta
): void {
  const aoa: Array<Array<string | number>> = [];
  if (meta.companyName) aoa.push([meta.companyName]);
  aoa.push([meta.title]);
  if (meta.subtitle) aoa.push([meta.subtitle]);
  aoa.push([]);
  aoa.push(columns.map((c) => c.header));

  for (const row of rows) {
    aoa.push(
      columns.map((col) => {
        const raw = row[col.key];
        if (typeof raw === 'number') return raw;
        const formatted = col.format ? col.format(raw, row) : raw ?? '';
        return typeof formatted === 'number' ? formatted : String(formatted);
      })
    );
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = columns.map((col) => ({
    wch: Math.max(col.header.length + 4, 15),
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan');
  XLSX.writeFile(wb, `${meta.filenameBase}.xlsx`);
}

export function exportReportPdf(
  columns: ExportColumn[],
  rows: Array<Record<string, unknown>>,
  meta: ExportMeta
): void {
  const orientation =
    typeof meta.landscape === 'boolean'
      ? meta.landscape
        ? 'landscape'
        : 'portrait'
      : columns.length > 6
        ? 'landscape'
        : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });

  let cursorY = 14;
  if (meta.companyName) {
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(meta.companyName, 14, cursorY);
    cursorY += 5;
  }
  if (meta.companyAddress) {
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(90);
    doc.text(meta.companyAddress, 14, cursorY);
    cursorY += 5;
  }

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(meta.title, 14, cursorY);
  cursorY += 5.5;

  if (meta.subtitle) {
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(meta.subtitle, 14, cursorY);
    cursorY += 5;
  }

  const body = resolveRows(columns, rows).map((r) => r.map((c) => String(c ?? '')));
  const columnStyles: Record<number, { halign: 'left' | 'right' | 'center' }> = {};
  columns.forEach((c, idx) => {
    if (c.align) columnStyles[idx] = { halign: c.align };
  });

  autoTable(doc, {
    startY: cursorY + 2,
    head: [columns.map((c) => c.header)],
    body,
    styles: {
      fontSize: 8,
      cellPadding: 2.4,
      lineColor: [226, 232, 240],
      lineWidth: 0.1,
    },
    headStyles: {
      fillColor: [21, 101, 192],
      textColor: 255,
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles,
  });

  doc.save(`${meta.filenameBase}.pdf`);
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
