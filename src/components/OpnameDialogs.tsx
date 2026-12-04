import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
} from '@mui/material';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Printer,
  Upload,
  X,
} from 'lucide-react';
import Papa from 'papaparse';
import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import * as XLSX from 'xlsx';
import { formatAngka, formatRupiah, formatTanggal } from '../lib/format.ts';
import { triggerSmartPrint, type PrinterOrientation } from '../lib/printHelper.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type { BarangItem } from '../types/master.ts';
import type { OpnameChangedItem, OpnameRecord } from '../types/transaksi.ts';

export interface PrintableOpnameRow {
  kode: string;
  nama: string;
  satuanKode: string;
  stokSistem: number;
  stokFisik: number | null;
  sudahDihitung: boolean;
  keterangan: string;
}

interface CetakLembarHitungDialogProps {
  open: boolean;
  onClose: () => void;
  noBukti: string;
  tanggal: string;
  gudangNama: string;
  kategoriNama: string;
  keterangan: string;
  rows: PrintableOpnameRow[];
}

export function CetakLembarHitungDialog({
  open,
  onClose,
  noBukti,
  tanggal,
  gudangNama,
  kategoriNama,
  keterangan,
  rows,
}: CetakLembarHitungDialogProps) {
  const branding = useAppStore((s) => s.branding);
  const devicePrinterName = useAppStore((s) => s.devicePrinterName);
  const [showStokSistem, setShowStokSistem] = useState(false);
  const [orientation, setOrientation] = useState<PrinterOrientation>(
    branding.printer_orientasi || 'PORTRAIT'
  );

  useEffect(() => {
    if (open) {
      setOrientation(branding.printer_orientasi || 'PORTRAIT');
    }
  }, [open, branding.printer_orientasi]);

  const handleDownloadPdf = () => {
    const isLandscape = orientation === 'LANDSCAPE';
    const doc = new jsPDF({
      orientation: isLandscape ? 'landscape' : 'portrait',
      unit: 'mm',
      format: 'a4',
    });
    let y = 14;
    if (branding.nama_perusahaan) {
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.text(branding.nama_perusahaan, 14, y);
      y += 5;
    }
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text('LEMBAR HITUNG STOK OPNAME', 14, y);
    y += 6;

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`No. Dokumen: ${noBukti || '(Draf Baru)'}    |    Tanggal: ${formatTanggal(tanggal)}`, 14, y);
    y += 4.5;
    doc.text(`Gudang: ${gudangNama || '-'}    |    Kategori: ${kategoriNama || 'Semua / Campuran'}`, 14, y);
    y += 4.5;
    if (keterangan) {
      doc.text(`Keterangan: ${keterangan}`, 14, y);
      y += 4.5;
    }

    const head = showStokSistem
      ? [['No', 'Kode', 'Nama Barang', 'Satuan', 'Stok Sistem', 'Stok Fisik', 'Keterangan']]
      : [['No', 'Kode', 'Nama Barang', 'Satuan', 'Stok Fisik', 'Keterangan']];

    const body = rows.map((r, idx) =>
      showStokSistem
        ? [
            String(idx + 1),
            r.kode,
            r.nama,
            r.satuanKode,
            formatAngka(r.stokSistem),
            r.sudahDihitung && r.stokFisik !== null ? formatAngka(r.stokFisik) : '',
            r.keterangan || '',
          ]
        : [
            String(idx + 1),
            r.kode,
            r.nama,
            r.satuanKode,
            sudah_dihitung_text(r),
            r.keterangan || '',
          ]
    );

    autoTable(doc, {
      startY: y + 2,
      head,
      body,
      styles: {
        fontSize: 8.5,
        cellPadding: 3,
        lineColor: [180, 190, 205],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [21, 101, 192],
        textColor: 255,
        fontStyle: 'bold',
      },
      columnStyles: showStokSistem
        ? {
            0: { halign: 'center', cellWidth: 10 },
            1: { cellWidth: 24 },
            3: { halign: 'center', cellWidth: 16 },
            4: { halign: 'right', cellWidth: 22 },
            5: { halign: 'right', cellWidth: 26 },
          }
        : {
            0: { halign: 'center', cellWidth: 10 },
            1: { cellWidth: 26 },
            3: { halign: 'center', cellWidth: 18 },
            4: { halign: 'right', cellWidth: 28 },
          },
    });

    const finalY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 30) + 14;
    const maxY = orientation === 'LANDSCAPE' ? 182 : 265;
    if (finalY < maxY) {
      doc.setFontSize(9);
      const rightSigX = orientation === 'LANDSCAPE' ? 205 : 135;
      doc.text('Petugas Hitung,', 24, finalY);
      doc.text('Supervisor / Pemeriksa,', rightSigX, finalY);
      doc.line(20, finalY + 18, 70, finalY + 18);
      doc.line(rightSigX - 5, finalY + 18, rightSigX + 50, finalY + 18);
    }

    doc.save(`lembar-hitung-${noBukti || 'opname'}-${tanggal}.pdf`);
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth={orientation === 'LANDSCAPE' ? 'lg' : 'md'} fullWidth>
      <DialogTitle className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-display font-bold">Pratinjau Lembar Hitung Stok Opname</span>
        <div className="flex flex-wrap items-center gap-2">
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={showStokSistem}
                onChange={(e) => setShowStokSistem(e.target.checked)}
              />
            }
            label={<span className="text-xs">Tampilkan Stok Sistem</span>}
          />
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Orientasi A4</InputLabel>
            <Select
              label="Orientasi A4"
              value={orientation}
              onChange={(e) => setOrientation(e.target.value as PrinterOrientation)}
            >
              <MenuItem value="PORTRAIT">Vertikal (Portrait)</MenuItem>
              <MenuItem value="LANDSCAPE">Horizontal (Landscape)</MenuItem>
            </Select>
          </FormControl>
          <Button
            size="small"
            variant="outlined"
            startIcon={<Download className="w-4 h-4" />}
            onClick={handleDownloadPdf}
          >
            Unduh PDF
          </Button>
          <Button
            size="small"
            variant="contained"
            startIcon={<Printer className="w-4 h-4" />}
            onClick={() => {
              void triggerSmartPrint({
                paper: 'A4',
                orientation,
                deviceName: devicePrinterName,
                silent: false,
              });
            }}
          >
            Cetak
          </Button>
          <Button size="small" variant="outlined" onClick={onClose} startIcon={<X className="w-4 h-4" />}>
            Tutup
          </Button>
        </div>
      </DialogTitle>
      <DialogContent>
        <div className="bg-slate-100 dark:bg-slate-900/70 p-4 rounded-xl overflow-auto">
          <div
            className={`bg-white text-slate-900 p-6 rounded-lg border border-slate-200 mx-auto shadow-sm text-xs ${
              orientation === 'LANDSCAPE' ? 'max-w-[1020px]' : 'max-w-[780px]'
            }`}
          >
            <div className="flex items-start justify-between border-b border-slate-300 pb-3 mb-3">
              <div>
                <div className="font-bold text-sm uppercase">{branding.nama_perusahaan || 'TOKO'}</div>
                {branding.alamat && <div className="text-[11px] text-slate-600">{branding.alamat}</div>}
              </div>
              <div className="text-right">
                <div className="font-bold text-sm text-[#1565C0]">LEMBAR HITUNG STOK OPNAME</div>
                <div className="font-tabular text-[11px] text-slate-600">
                  No: {noBukti || 'Otomatis / Draf'} · {formatTanggal(tanggal)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3 text-[11px] bg-slate-50 p-2.5 rounded border border-slate-200">
              <div>
                <span className="text-slate-500">Gudang:</span> <strong>{gudangNama || '-'}</strong>
              </div>
              <div>
                <span className="text-slate-500">Kategori:</span>{' '}
                <strong>{kategoriNama || 'Kosong / Campuran'}</strong>
              </div>
              <div>
                <span className="text-slate-500">Total Item:</span>{' '}
                <strong className="font-tabular">{rows.length}</strong>
              </div>
              {keterangan && (
                <div className="col-span-2 sm:col-span-3">
                  <span className="text-slate-500">Keterangan:</span> {keterangan}
                </div>
              )}
            </div>

            <table className="w-full text-left border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 py-1.5 px-2 w-10 text-center">No</th>
                  <th className="border border-slate-300 py-1.5 px-2 w-24">Kode</th>
                  <th className="border border-slate-300 py-1.5 px-2">Nama Barang</th>
                  <th className="border border-slate-300 py-1.5 px-2 w-16 text-center">Satuan</th>
                  {showStokSistem && (
                    <th className="border border-slate-300 py-1.5 px-2 w-20 text-right">Stok Sistem</th>
                  )}
                  <th className="border border-slate-300 py-1.5 px-2 w-28 text-center">Stok Fisik</th>
                  <th className="border border-slate-300 py-1.5 px-2 w-32">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={`${r.kode}-${idx}`}>
                    <td className="border border-slate-300 py-2 px-2 text-center font-tabular">{idx + 1}</td>
                    <td className="border border-slate-300 py-2 px-2 font-tabular font-semibold">{r.kode}</td>
                    <td className="border border-slate-300 py-2 px-2">{r.nama}</td>
                    <td className="border border-slate-300 py-2 px-2 text-center">{r.satuanKode}</td>
                    {showStokSistem && (
                      <td className="border border-slate-300 py-2 px-2 text-right font-tabular">
                        {formatAngka(r.stokSistem)}
                      </td>
                    )}
                    <td className="border border-slate-300 py-2 px-2 text-right font-tabular">
                      {r.sudahDihitung && r.stokFisik !== null ? (
                        formatAngka(r.stokFisik)
                      ) : (
                        <div className="h-4 border-b border-dashed border-slate-400" />
                      )}
                    </td>
                    <td className="border border-slate-300 py-2 px-2 text-[11px]">{r.keterangan}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid grid-cols-2 gap-8 mt-8 pt-4 text-center text-[11px]">
              <div>
                <div className="mb-12">Petugas Hitung,</div>
                <div className="border-t border-slate-400 w-44 mx-auto pt-1">( ________________________ )</div>
              </div>
              <div>
                <div className="mb-12">Supervisor / Pemeriksa,</div>
                <div className="border-t border-slate-400 w-44 mx-auto pt-1">( ________________________ )</div>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function sudah_dihitung_text(r: PrintableOpnameRow): string {
  return r.sudahDihitung && r.stokFisik !== null ? formatAngka(r.stokFisik) : '';
}

// ============================================================================
// IMPORT STOK FISIK CSV / XLSX DIALOG
// ============================================================================

export interface ImportedStokItem {
  barang: BarangItem;
  stokFisik: number;
  keterangan: string;
}

interface ImportStokFisikDialogProps {
  open: boolean;
  onClose: () => void;
  barangList: BarangItem[];
  onApply: (items: ImportedStokItem[], overwriteExisting: boolean) => void;
}

export function ImportStokFisikDialog({
  open,
  onClose,
  barangList,
  onApply,
}: ImportStokFisikDialogProps) {
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, unknown>>>([]);
  const [kodeCol, setKodeCol] = useState('');
  const [fisikCol, setFisikCol] = useState('');
  const [ketCol, setKetCol] = useState('');
  const [overwriteExisting, setOverwriteExisting] = useState(true);
  const [parseError, setParseError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setFileName('');
      setHeaders([]);
      setRawRows([]);
      setKodeCol('');
      setFisikCol('');
      setKetCol('');
      setParseError(null);
    }
  }, [open]);

  const barangLookup = useMemo(() => {
    const byKode = new Map<string, BarangItem>();
    const byBarcode = new Map<string, BarangItem>();
    for (const b of barangList) {
      if (b.kode) byKode.set(b.kode.trim().toLowerCase(), b);
      if (b.barcode) byBarcode.set(b.barcode.trim().toLowerCase(), b);
      for (const s of b.satuan_list) {
        if (s.barcode_satuan) byBarcode.set(s.barcode_satuan.trim().toLowerCase(), b);
      }
    }
    return { byKode, byBarcode };
  }, [barangList]);

  const detectColumns = (cols: string[]) => {
    const findCol = (patterns: RegExp[]) =>
      cols.find((c) => patterns.some((rx) => rx.test(c.trim()))) || '';
    setKodeCol(findCol([/^kode$/i, /kode.?barang/i, /barcode/i, /sku/i]) || cols[0] || '');
    setFisikCol(
      findCol([/stok.?fisik/i, /^fisik$/i, /^qty$/i, /jumlah/i, /hitung/i]) || cols[1] || ''
    );
    setKetCol(findCol([/ket/i, /catatan/i, /note/i]));
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setParseError(null);

    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.csv')) {
        const text = await file.text();
        const res = Papa.parse<Record<string, unknown>>(text, {
          header: true,
          skipEmptyLines: true,
        });
        if (res.errors.length > 0 && res.data.length === 0) {
          throw new Error(res.errors[0].message || 'Gagal membaca file CSV.');
        }
        const cols = res.meta.fields || Object.keys(res.data[0] || {});
        setHeaders(cols);
        setRawRows(res.data);
        detectColumns(cols);
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        if (!sheetName) throw new Error('Sheet Excel kosong.');
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
          defval: '',
        });
        const cols = Object.keys(rows[0] || {});
        setHeaders(cols);
        setRawRows(rows);
        detectColumns(cols);
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Format file tidak dapat dibaca.');
      setHeaders([]);
      setRawRows([]);
    }
  };

  const preview = useMemo(() => {
    if (!kodeCol || !fisikCol || rawRows.length === 0) {
      return { matched: [] as ImportedStokItem[], unmatched: [] as Array<{ rowNo: number; key: string; reason: string }> };
    }
    const matched: ImportedStokItem[] = [];
    const unmatched: Array<{ rowNo: number; key: string; reason: string }> = [];
    const seenIds = new Set<number>();

    rawRows.forEach((row, idx) => {
      const keyRaw = String(row[kodeCol] ?? '').trim();
      const fisikRaw = String(row[fisikCol] ?? '').replace(',', '.').trim();
      const ketRaw = ketCol ? String(row[ketCol] ?? '').trim() : '';

      if (!keyRaw) {
        unmatched.push({ rowNo: idx + 2, key: '(Kosong)', reason: 'Kode/Barcode kosong' });
        return;
      }

      const brg =
        barangLookup.byKode.get(keyRaw.toLowerCase()) ||
        barangLookup.byBarcode.get(keyRaw.toLowerCase());
      if (!brg) {
        unmatched.push({ rowNo: idx + 2, key: keyRaw, reason: 'Barang tidak ditemukan di master' });
        return;
      }

      if (fisikRaw === '') {
        unmatched.push({ rowNo: idx + 2, key: keyRaw, reason: 'Stok Fisik kosong (dilewati)' });
        return;
      }

      const num = Number(fisikRaw);
      if (!Number.isFinite(num) || num < 0) {
        unmatched.push({ rowNo: idx + 2, key: keyRaw, reason: `Angka tidak valid (${fisikRaw})` });
        return;
      }

      if (seenIds.has(brg.id)) {
        const existingIdx = matched.findIndex((m) => m.barang.id === brg.id);
        if (existingIdx >= 0) matched[existingIdx] = { barang: brg, stokFisik: num, keterangan: ketRaw };
      } else {
        seenIds.add(brg.id);
        matched.push({ barang: brg, stokFisik: num, keterangan: ketRaw });
      }
    });

    return { matched, unmatched };
  }, [rawRows, kodeCol, fisikCol, ketCol, barangLookup]);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle className="font-display font-bold flex items-center gap-2">
        <FileSpreadsheet className="w-5 h-5 text-[#1565C0]" />
        Import Hasil Hitung Stok Fisik (CSV / XLSX)
      </DialogTitle>
      <DialogContent className="space-y-4">
        <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">
              {fileName ? `File dipilih: ${fileName}` : 'Pilih file CSV atau Excel (.xlsx / .xls)'}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Kolom minimal: <strong>Kode / Barcode</strong> dan <strong>Stok Fisik</strong>. Nilai negatif atau kosong dilewati.
            </div>
          </div>
          <Button component="label" variant="outlined" startIcon={<Upload className="w-4 h-4" />}>
            Pilih File
            <input type="file" hidden accept=".csv,.xlsx,.xls" onChange={handleFileChange} />
          </Button>
        </div>

        {parseError && <Alert severity="error">{parseError}</Alert>}

        {headers.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormControl size="small" fullWidth>
              <InputLabel>Kolom Kode / Barcode</InputLabel>
              <Select label="Kolom Kode / Barcode" value={kodeCol} onChange={(e) => setKodeCol(e.target.value)}>
                {headers.map((h) => (
                  <MenuItem key={h} value={h}>{h}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small" fullWidth>
              <InputLabel>Kolom Stok Fisik</InputLabel>
              <Select label="Kolom Stok Fisik" value={fisikCol} onChange={(e) => setFisikCol(e.target.value)}>
                {headers.map((h) => (
                  <MenuItem key={h} value={h}>{h}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small" fullWidth>
              <InputLabel>Kolom Keterangan (Opsional)</InputLabel>
              <Select label="Kolom Keterangan (Opsional)" value={ketCol} onChange={(e) => setKetCol(e.target.value)}>
                <MenuItem value="">— Tidak Ada —</MenuItem>
                {headers.map((h) => (
                  <MenuItem key={h} value={h}>{h}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>
        )}

        {rawRows.length > 0 && (
          <div className="space-y-3">
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={overwriteExisting}
                  onChange={(e) => setOverwriteExisting(e.target.checked)}
                />
              }
              label={
                <span className="text-xs">
                  Timpa Stok Fisik pada barang yang sudah dihitung sebelumnya (barang yang belum ada di grid akan ditambahkan)
                </span>
              }
            />

            <div className="flex flex-wrap gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                {preview.matched.length} barang cocok &amp; siap diimpor
              </span>
              {preview.unmatched.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-semibold">
                  <AlertTriangle className="w-4 h-4" />
                  {preview.unmatched.length} baris dilewati
                </span>
              )}
            </div>

            {preview.unmatched.length > 0 && (
              <div className="max-h-36 overflow-auto rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-2.5 text-xs space-y-1">
                {preview.unmatched.slice(0, 20).map((u, idx) => (
                  <div key={idx} className="flex justify-between gap-2 text-amber-900 dark:text-amber-200">
                    <span>Baris {u.rowNo}: <strong>{u.key}</strong></span>
                    <span>{u.reason}</span>
                  </div>
                ))}
                {preview.unmatched.length > 20 && (
                  <div className="text-amber-700 italic">...dan {preview.unmatched.length - 20} baris lainnya.</div>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
      <DialogActions className="px-6 pb-4">
        <Button onClick={onClose}>Batal</Button>
        <Button
          variant="contained"
          disabled={preview.matched.length === 0}
          onClick={() => {
            onApply(preview.matched, overwriteExisting);
            onClose();
          }}
        >
          Terapkan ke Grid ({preview.matched.length} barang)
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ============================================================================
// STOK SISTEM BERUBAH CONFIRMATION DIALOG
// ============================================================================

interface StokBerubahDialogProps {
  open: boolean;
  items: OpnameChangedItem[];
  submitting: boolean;
  onClose: () => void;
  onForcePost: () => void;
}

export function StokBerubahDialog({
  open,
  items,
  submitting,
  onClose,
  onForcePost,
}: StokBerubahDialogProps) {
  return (
    <Dialog open={open} onClose={submitting ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle className="font-display font-bold flex items-center gap-2 text-amber-700 dark:text-amber-400">
        <AlertTriangle className="w-5 h-5" />
        Perubahan Stok Sistem Terdeteksi Sebelum Posting
      </DialogTitle>
      <DialogContent className="space-y-3">
        <Alert severity="warning">
          Stok sistem beberapa barang telah berubah sejak baris opname dimuat (misalnya karena ada penjualan atau pembelian baru).
          Selisih akan dihitung ulang berdasarkan <strong>Stok Terkini</strong> di database.
        </Alert>

        <div className="overflow-x-auto max-h-72 border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 px-3">Kode &amp; Nama Barang</th>
                <th className="py-2 px-2 text-right">Stok Saat Dimuat</th>
                <th className="py-2 px-2 text-right">Stok Terkini</th>
                <th className="py-2 px-2 text-right">Stok Fisik</th>
                <th className="py-2 px-3 text-right">Selisih Baru</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((it) => (
                <tr key={it.barang_id}>
                  <td className="py-2 px-3">
                    <div className="font-semibold font-tabular">{it.barang_kode}</div>
                    <div className="text-slate-600 dark:text-slate-300">{it.barang_nama}</div>
                  </td>
                  <td className="py-2 px-2 text-right font-tabular">
                    {formatAngka(it.snapshot_stok_sistem)} {it.satuan_kode}
                  </td>
                  <td className="py-2 px-2 text-right font-tabular font-semibold text-[#1565C0]">
                    {formatAngka(it.live_stok_sistem)} {it.satuan_kode}
                  </td>
                  <td className="py-2 px-2 text-right font-tabular">
                    {formatAngka(it.stok_fisik)} {it.satuan_kode}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-tabular font-bold ${
                      it.selisih_baru > 0
                        ? 'text-emerald-600'
                        : it.selisih_baru < 0
                          ? 'text-red-600'
                          : 'text-slate-500'
                    }`}
                  >
                    {it.selisih_baru > 0 ? `+${formatAngka(it.selisih_baru)}` : formatAngka(it.selisih_baru)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DialogContent>
      <DialogActions className="px-6 pb-4">
        <Button onClick={onClose} disabled={submitting}>
          Periksa Ulang
        </Button>
        <Button variant="contained" color="warning" onClick={onForcePost} disabled={submitting}>
          {submitting ? 'Memposting...' : 'Tetap Posting dengan Stok Terkini'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ============================================================================
// DETAIL DOKUMEN OPNAME DIALOG
// ============================================================================

interface DetailOpnameDialogProps {
  record: OpnameRecord | null;
  canViewCost: boolean;
  onClose: () => void;
  onPrintLembar: (record: OpnameRecord) => void;
}

export function DetailOpnameDialog({
  record,
  canViewCost,
  onClose,
  onPrintLembar,
}: DetailOpnameDialogProps) {
  if (!record) return null;

  const counted = record.details.filter((d) => d.sudah_dihitung);
  const netValue = counted.reduce((s, d) => s + d.nilai_selisih, 0);

  return (
    <Dialog open={Boolean(record)} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-display font-bold">Detail Dokumen {record.no_bukti}</span>
          <span className="ml-2 text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
            {record.status}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="small"
            variant="outlined"
            startIcon={<Printer className="w-4 h-4" />}
            onClick={() => onPrintLembar(record)}
          >
            Lembar Hitung
          </Button>
          <Button size="small" onClick={onClose}>
            Tutup
          </Button>
        </div>
      </DialogTitle>
      <DialogContent className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-slate-500">Tanggal</div>
            <div className="font-semibold font-tabular">{formatTanggal(record.tanggal)}</div>
          </div>
          <div>
            <div className="text-slate-500">Gudang</div>
            <div className="font-semibold">{record.gudang_nama || '-'}</div>
          </div>
          <div>
            <div className="text-slate-500">Kategori</div>
            <div className="font-semibold">{record.kategori_nama || 'Kosong / Campuran'}</div>
          </div>
          <div>
            <div className="text-slate-500">Dihitung / Total</div>
            <div className="font-semibold font-tabular">
              {counted.length} / {record.details.length} barang
            </div>
          </div>
          {record.keterangan && (
            <div className="col-span-2 sm:col-span-4">
              <span className="text-slate-500">Keterangan:</span> {record.keterangan}
            </div>
          )}
          {record.status === 'BATAL' && record.alasan_batal && (
            <div className="col-span-2 sm:col-span-4 text-red-600 dark:text-red-400">
              <strong>Alasan Pembatalan:</strong> {record.alasan_batal}
            </div>
          )}
        </div>

        <div className="overflow-x-auto max-h-96 border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 px-2 text-center w-10">No</th>
                <th className="py-2 px-2">Kode</th>
                <th className="py-2 px-2">Nama Barang</th>
                <th className="py-2 px-2 text-center">Satuan</th>
                <th className="py-2 px-2 text-right">Stok Sistem</th>
                <th className="py-2 px-2 text-right">Stok Fisik</th>
                <th className="py-2 px-2 text-right">Selisih</th>
                {canViewCost && <th className="py-2 px-2 text-right">HPP</th>}
                {canViewCost && <th className="py-2 px-2 text-right">Nilai Selisih</th>}
                <th className="py-2 px-2">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {record.details.map((d, idx) => (
                <tr key={d.id} className={!d.sudah_dihitung ? 'bg-slate-50/70 dark:bg-slate-800/30 text-slate-400' : ''}>
                  <td className="py-2 px-2 text-center font-tabular">{idx + 1}</td>
                  <td className="py-2 px-2 font-tabular font-semibold">{d.barang_kode}</td>
                  <td className="py-2 px-2">{d.barang_nama}</td>
                  <td className="py-2 px-2 text-center">{d.satuan_kode}</td>
                  <td className="py-2 px-2 text-right font-tabular">{formatAngka(d.stok_sistem)}</td>
                  <td className="py-2 px-2 text-right font-tabular font-semibold">
                    {d.sudah_dihitung && d.stok_fisik !== null ? formatAngka(d.stok_fisik) : 'Belum'}
                  </td>
                  <td
                    className={`py-2 px-2 text-right font-tabular font-semibold ${
                      !d.sudah_dihitung
                        ? 'text-slate-400'
                        : d.selisih > 0
                          ? 'text-emerald-600'
                          : d.selisih < 0
                            ? 'text-red-600'
                            : 'text-slate-500'
                    }`}
                  >
                    {!d.sudah_dihitung
                      ? '—'
                      : d.selisih > 0
                        ? `+${formatAngka(d.selisih)}`
                        : formatAngka(d.selisih)}
                  </td>
                  {canViewCost && <td className="py-2 px-2 text-right font-tabular">{formatRupiah(d.hpp_satuan)}</td>}
                  {canViewCost && (
                    <td
                      className={`py-2 px-2 text-right font-tabular font-semibold ${
                        !d.sudah_dihitung
                          ? 'text-slate-400'
                          : d.nilai_selisih > 0
                            ? 'text-emerald-600'
                            : d.nilai_selisih < 0
                              ? 'text-red-600'
                              : ''
                      }`}
                    >
                      {d.sudah_dihitung ? formatRupiah(d.nilai_selisih) : '—'}
                    </td>
                  )}
                  <td className="py-2 px-2">{d.keterangan}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {canViewCost && (
          <div className="flex justify-end text-xs font-tabular">
            <span>
              Total Nilai Selisih Bersih:{' '}
              <strong className={netValue > 0 ? 'text-emerald-600' : netValue < 0 ? 'text-red-600' : ''}>
                {formatRupiah(netValue)}
              </strong>
            </span>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
