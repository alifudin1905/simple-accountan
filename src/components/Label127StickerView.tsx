import { useMemo } from 'react';
import { encodeCode128B } from '../lib/code128.ts';
import {
  computeStickerRows,
  resolveInlineSeparatorText,
  resolveSheetSpec,
  type Label127ItemInput,
  type Label127RenderContext,
  type Label127TemplateConfig,
  type StickerRenderedElement,
} from '../lib/label127.ts';

function isMonospaceKind(kind: StickerRenderedElement['kind']): boolean {
  return kind === 'kode_barang' || kind === 'kode_modal' || kind === 'tanggal_masuk';
}

export function SmallCode128Svg({
  value,
  heightMm = 4.2,
  scale = 1,
  align = 'left',
}: {
  value: string;
  heightMm?: number;
  scale?: number;
  align?: 'left' | 'center' | 'right';
}) {
  const encoded = useMemo(() => encodeCode128B(value), [value]);
  if (!encoded) return null;
  return (
    <div
      className={`flex w-full ${
        align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-start'
      }`}
    >
      <svg
        viewBox={`0 0 ${encoded.totalModules} 20`}
        preserveAspectRatio="none"
        style={{
          width: '72%',
          height: `${Math.max(2.2, heightMm * scale)}mm`,
          display: 'block',
        }}
        aria-label={`Barcode ${value}`}
      >
        {encoded.bars.map((bar, idx) => (
          <rect key={idx} x={bar.x} y={0} width={bar.w} height={20} fill="#0f172a" />
        ))}
      </svg>
    </div>
  );
}

export function Label127StickerView({
  item,
  template,
  context,
  scale = 1,
}: {
  item: Omit<Label127ItemInput, 'copies'> | null;
  template: Label127TemplateConfig;
  context: Label127RenderContext;
  scale?: number;
}) {
  const rows = useMemo(
    () => (item ? computeStickerRows(item, template, context) : []),
    [item, template, context]
  );

  if (!item) return null;

  const spec = resolveSheetSpec(template);
  const isMiniSticker = spec.labelHeightMm <= 14;
  const joinSep = resolveInlineSeparatorText(template.inlineSeparator);

  return (
    <div
      className={`w-full h-full flex flex-col ${
        isMiniSticker && rows.length <= 1 ? 'justify-center' : 'justify-start'
      } overflow-hidden text-slate-900 select-none`}
      style={{
        padding: `${template.paddingYmm * scale}mm ${template.paddingXmm * scale}mm`,
        gap: `${(isMiniSticker ? 0.15 : 0.45) * scale}mm`,
      }}
    >
      {rows.map((vRow) => {
        if (vRow.isBarcodeRow && vRow.items[0]?.barcodeValue) {
          const bItem = vRow.items[0];
          const barcodeVal = bItem.barcodeValue;
          if (!barcodeVal) return null;
          return (
            <div key={vRow.rowKey} className="pt-0.5 min-w-0">
              <SmallCode128Svg
                value={barcodeVal}
                heightMm={template.barcodeHeightMm}
                scale={scale}
                align={bItem.align}
              />
              {template.showBarcodeText && (
                <div
                  className="font-mono text-slate-600 leading-none mt-0.5 truncate"
                  style={{
                    fontSize: `${bItem.fontSizePt * scale}pt`,
                    fontWeight: bItem.bold ? 700 : 400,
                    textAlign: bItem.align,
                  }}
                >
                  {bItem.text}
                </div>
              )}
            </div>
          );
        }

        if (vRow.items.length === 1) {
          const single = vRow.items[0];
          return (
            <div
              key={vRow.rowKey}
              className={`${isMiniSticker ? 'leading-none truncate' : 'leading-tight break-words line-clamp-2'} ${
                isMonospaceKind(single.kind) ? 'font-mono' : ''
              }`}
              style={{
                fontSize: `${single.fontSizePt * scale}pt`,
                fontWeight: single.bold ? 700 : 400,
                textAlign: single.align,
                color: single.kind === 'store_name' || single.kind === 'tanggal_masuk' ? '#475569' : '#0f172a',
              }}
            >
              {single.text}
            </div>
          );
        }

        const leftGroup = vRow.items.filter((x) => x.align === 'left');
        const centerGroup = vRow.items.filter((x) => x.align === 'center');
        const rightGroup = vRow.items.filter((x) => x.align === 'right');

        return (
          <div
            key={vRow.rowKey}
            className={`flex items-baseline justify-between gap-1 ${
              isMiniSticker ? 'leading-none' : 'leading-tight'
            } min-w-0`}
          >
            <div className="flex items-baseline min-w-0 truncate">
              {leftGroup.map((el, idx) => (
                <span
                  key={el.blockId}
                  className={`${isMonospaceKind(el.kind) ? 'font-mono' : ''} truncate`}
                  style={{
                    fontSize: `${el.fontSizePt * scale}pt`,
                    fontWeight: el.bold ? 700 : 400,
                    color: el.kind === 'store_name' ? '#475569' : '#0f172a',
                  }}
                >
                  {idx > 0 ? joinSep : ''}
                  {el.text}
                </span>
              ))}
            </div>

            {centerGroup.length > 0 && (
              <div className="flex items-baseline shrink min-w-0 truncate text-center">
                {centerGroup.map((el, idx) => (
                  <span
                    key={el.blockId}
                    className={isMonospaceKind(el.kind) ? 'font-mono' : ''}
                    style={{
                      fontSize: `${el.fontSizePt * scale}pt`,
                      fontWeight: el.bold ? 700 : 400,
                    }}
                  >
                    {idx > 0 ? joinSep : ''}
                    {el.text}
                  </span>
                ))}
              </div>
            )}

            {rightGroup.length > 0 && (
              <div className="flex items-baseline shrink-0 text-right">
                {rightGroup.map((el, idx) => (
                  <span
                    key={el.blockId}
                    className={isMonospaceKind(el.kind) ? 'font-mono' : ''}
                    style={{
                      fontSize: `${el.fontSizePt * scale}pt`,
                      fontWeight: el.bold ? 700 : 400,
                      color: el.kind === 'tanggal_masuk' ? '#475569' : '#0f172a',
                    }}
                  >
                    {idx > 0 ? joinSep : ''}
                    {el.text}
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
