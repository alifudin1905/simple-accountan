import { Button } from '@mui/material';
import { ArrowLeft, Tag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Label127TemplateDesigner } from '../components/Label127TemplateDesigner.tsx';

export function LabelTemplateSettingsPage() {
  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Tag className="w-5 h-5 text-[#1565C0]" />
            Pengaturan &amp; Desain Templat Label Stiker (TJ 127 / 123 / 99)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Pilih variasi siap pakai untuk label standar (TJ 127) maupun label item kecil (TJ 123
            &amp; TJ 99), atur urutan elemen, tanggal ringkas, huruf kapital/normal, atau desain
            ukuran sendiri.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            component={Link}
            to="/pengaturan/umum"
            size="small"
            variant="outlined"
            startIcon={<ArrowLeft className="w-3.5 h-3.5" />}
          >
            Pengaturan Umum &amp; Kolom Barang
          </Button>
          <Button
            component={Link}
            to="/transaksi/pembelian"
            size="small"
            variant="contained"
          >
            Ke Transaksi Pembelian
          </Button>
        </div>
      </div>

      <Label127TemplateDesigner />
    </div>
  );
}
