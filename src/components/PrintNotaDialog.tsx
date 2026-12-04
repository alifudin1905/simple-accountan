import { Button, Checkbox, Dialog, DialogContent, DialogTitle, FormControl, FormControlLabel, InputLabel, MenuItem, Select } from '@mui/material';
import { Printer, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { encodeKodeModal } from '../../shared/kodeModal.ts';
import { formatAngka, formatRupiah, formatTanggal } from '../lib/format.ts';
import {
  triggerSmartPrint,
  type PrinterOrientation,
  type PrinterPaperSize,
} from '../lib/printHelper.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type { JualRecord } from '../types/transaksi.ts';

interface PrintNotaDialogProps {
  open: boolean;
  faktur: JualRecord | null;
  onClose: () => void;
}

export function PrintNotaDialog({ open, faktur, onClose }: PrintNotaDialogProps) {
  const branding = useAppStore((s) => s.branding);
  const kodeModalConfig = useAppStore((s) => s.kodeModalConfig);
  const devicePrinterName = useAppStore((s) => s.devicePrinterName);
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const [paper, setPaper] = useState<PrinterPaperSize>(branding.printer_ukuran_kertas || '80MM');
  const [orientation, setOrientation] = useState<PrinterOrientation>(branding.printer_orientasi || 'PORTRAIT');
  const [showKodeModal, setShowKodeModal] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPaper(branding.printer_ukuran_kertas || '80MM');
    setOrientation(branding.printer_orientasi || 'PORTRAIT');
  }, [open, branding.printer_ukuran_kertas, branding.printer_orientasi]);

  if (!faktur) return null;

  const isThermal = paper === '58MM' || paper === '80MM';
  const widthClass =
    paper === '58MM'
      ? 'max-w-[230px]'
      : paper === '80MM'
        ? 'max-w-[320px]'
        : paper === 'A5'
          ? orientation === 'LANDSCAPE'
            ? 'max-w-[700px]'
            : 'max-w-[540px]'
          : orientation === 'LANDSCAPE'
            ? 'max-w-[960px]'
            : 'max-w-[720px]';

  const handlePrint = async () => {
    const res = await triggerSmartPrint({
      paper,
      orientation,
      deviceName: devicePrinterName,
      silent: false,
    });
    if (!res.ok && res.error) {
      showSnackbar(res.error, 'info');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth={orientation === 'LANDSCAPE' && !isThermal ? 'lg' : 'md'} fullWidth>
      <DialogTitle className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-display font-bold">Pratinjau Nota Penjualan</span>
        <div className="flex flex-wrap items-center gap-2">
          {kodeModalConfig.aktif && (
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={showKodeModal}
                  onChange={(e) => setShowKodeModal(e.target.checked)}
                />
              }
              label={<span className="text-xs">Kode Modal</span>}
              sx={{ mr: 1 }}
            />
          )}
          <FormControl size="small" sx={{ minWidth: 110 }}>
            <InputLabel>Ukuran</InputLabel>
            <Select
              label="Ukuran"
              value={paper}
              onChange={(e) => setPaper(e.target.value as PrinterPaperSize)}
            >
              <MenuItem value="58MM">58 mm</MenuItem>
              <MenuItem value="80MM">80 mm</MenuItem>
              <MenuItem value="A5">A5</MenuItem>
              <MenuItem value="A4">A4</MenuItem>
            </Select>
          </FormControl>
          {!isThermal && (
            <FormControl size="small" sx={{ minWidth: 165 }}>
              <InputLabel>Orientasi</InputLabel>
              <Select
                label="Orientasi"
                value={orientation}
                onChange={(e) => setOrientation(e.target.value as PrinterOrientation)}
              >
                <MenuItem value="PORTRAIT">Vertikal (Portrait)</MenuItem>
                <MenuItem value="LANDSCAPE">Horizontal (Landscape)</MenuItem>
              </Select>
            </FormControl>
          )}
          <Button
            variant="contained"
            startIcon={<Printer className="w-4 h-4" />}
            onClick={handlePrint}
          >
            Cetak
          </Button>
          <Button variant="outlined" onClick={onClose} startIcon={<X className="w-4 h-4" />}>
            Tutup
          </Button>
        </div>
      </DialogTitle>

      <DialogContent>
        <div className="bg-slate-100 dark:bg-slate-900/80 p-4 sm:p-6 rounded-xl flex justify-center overflow-auto">
          <div
            className={`w-full ${widthClass} bg-white text-slate-900 p-5 rounded-lg border border-slate-200 shadow-sm ${
              isThermal ? 'font-mono text-xs' : 'text-sm'
            }`}
          >
            <div className="text-center border-b border-dashed border-slate-300 pb-3 mb-3">
              {branding.logo_data && (
                <img
                  src={branding.logo_data}
                  alt={branding.nama_perusahaan}
                  className="h-10 mx-auto mb-1.5 object-contain"
                />
              )}
              <div className="font-bold text-base uppercase tracking-tight">
                {branding.nama_perusahaan || 'TOKO'}
              </div>
              {branding.alamat && <div className="text-[11px] text-slate-600">{branding.alamat}</div>}
              {branding.telepon && <div className="text-[11px] text-slate-600">Telp: {branding.telepon}</div>}
            </div>

            <div className="space-y-1 text-[11px] border-b border-dashed border-slate-300 pb-2.5 mb-2.5">
              <div className="flex justify-between">
                <span>No. Faktur</span>
                <span className="font-bold font-tabular">{faktur.no_bukti}</span>
              </div>
              <div className="flex justify-between">
                <span>Tanggal</span>
                <span className="font-tabular">{formatTanggal(faktur.tanggal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Pelanggan</span>
                <span>{faktur.pelanggan_nama || 'UMUM'}</span>
              </div>
              <div className="flex justify-between">
                <span>Pembayaran</span>
                <span>
                  {faktur.cara_bayar} ({faktur.status === 'LUNAS' ? 'Lunas' : faktur.status === 'BATAL' ? 'Batal' : 'Kredit'})
                </span>
              </div>
            </div>

            <div className="space-y-2 border-b border-dashed border-slate-300 pb-2.5 mb-2.5">
              {faktur.details.map((d) => (
                <div key={d.id} className="text-[11px]">
                  <div className="font-semibold flex justify-between gap-2">
                    <span>
                      {d.barang_nama || d.barang_kode}
                      {d.qty < 0 ? ' (RETUR)' : ''}
                    </span>
                    {showKodeModal && kodeModalConfig.aktif && (
                      <span className="font-mono text-[10px] text-slate-600">
                        [{encodeKodeModal(d.hpp || 0, kodeModalConfig)}]
                      </span>
                    )}
                  </div>
                  <div className={`flex justify-between font-tabular ${d.qty < 0 ? 'text-rose-700' : 'text-slate-700'}`}>
                    <span>
                      {formatAngka(d.qty)} {d.satuan_kode} × {formatRupiah(d.harga_satuan)}
                      {d.diskon_persen > 0 ? ` (-${d.diskon_persen}%)` : ''}
                    </span>
                    <span className="font-semibold">{formatRupiah(d.subtotal)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1 text-[11px] font-tabular">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatRupiah(faktur.subtotal)}</span>
              </div>
              {faktur.diskon_nominal !== 0 && (
                <div className="flex justify-between">
                  <span>Diskon ({faktur.diskon_persen}%)</span>
                  <span>-{formatRupiah(faktur.diskon_nominal)}</span>
                </div>
              )}
              {faktur.ppn_nominal !== 0 && (
                <div className="flex justify-between">
                  <span>PPN ({faktur.ppn_persen}%)</span>
                  <span>{formatRupiah(faktur.ppn_nominal)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-300">
                <span>{faktur.total < 0 ? 'Total Retur' : 'Total'}</span>
                <span className={faktur.total < 0 ? 'text-rose-700' : ''}>{formatRupiah(faktur.total)}</span>
              </div>
              {faktur.total < 0 && faktur.cara_bayar === 'TUNAI' ? (
                <div className="flex justify-between font-semibold text-rose-700">
                  <span>Kembalikan Tunai</span>
                  <span>{formatRupiah(Math.abs(faktur.total))}</span>
                </div>
              ) : (
                <div className="flex justify-between">
                  <span>Dibayar</span>
                  <span>{formatRupiah(faktur.dibayar)}</span>
                </div>
              )}
              {faktur.kembalian > 0 && (
                <div className="flex justify-between">
                  <span>Kembali</span>
                  <span>{formatRupiah(faktur.kembalian)}</span>
                </div>
              )}
              {faktur.sisa_piutang > 0 && (
                <div className="flex justify-between font-semibold text-red-600">
                  <span>Sisa Piutang</span>
                  <span>{formatRupiah(faktur.sisa_piutang)}</span>
                </div>
              )}
              {faktur.sisa_piutang < 0 && (
                <div className="flex justify-between font-semibold text-rose-700">
                  <span>Kredit Pelanggan</span>
                  <span>{formatRupiah(Math.abs(faktur.sisa_piutang))}</span>
                </div>
              )}
            </div>

            <div className="text-center text-[11px] text-slate-500 mt-4 pt-2 border-t border-dashed border-slate-300">
              Terima kasih telah berbelanja.
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
