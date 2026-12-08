'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button, Spin } from 'antd';
import { DownloadOutlined, FileImageOutlined, FileOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PanelHeader } from '@/components/shared/PanelHeader';
import { DeleteConfirmDialog } from '@/components/layout/components/DeleteConfirmDialog';
import {
  ASSET_GRID_SIZES,
  DEFAULT_ASSET_GRID_SIZE_INDEX,
  getAdminAssetTargetRowHeight,
  isAssetGridListMode,
  nextAssetGridSize,
  type AssetGridSizeIndex,
} from '@/components/libraries/utils/assetGridPresentation';
import {
  GAME_ASSETS_DISPLAY_NAME,
  parseGameAssetsCategoryParam,
  type GameAssetStatus,
  type ProjectGameAsset,
} from '@/lib/services/gameAssetsService';
import styles from './GameAssetsPage.module.css';
import { saveUrl } from '@/lib/desktopRuntime';
import { showErrorToast } from '@/lib/utils/toast';

type ApiResponse = { assets: ProjectGameAsset[]; warnings: Array<{ source: string; message: string }> };

function formatBytes(value: number | null): string {
  if (!value) return '—';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function statusLabel(status: GameAssetStatus): string {
  return status === 'generating' ? 'Generating' : status.charAt(0).toUpperCase() + status.slice(1);
}

function isImage(asset: ProjectGameAsset): boolean {
  return asset.mimeType?.startsWith('image/') === true && asset.mimeType !== 'image/vnd.adobe.photoshop';
}

function isVideo(asset: ProjectGameAsset): boolean {
  return asset.mimeType === 'video/mp4';
}

function isAudio(asset: ProjectGameAsset): boolean {
  return asset.mimeType?.startsWith('audio/') === true;
}

const FALLBACK_ASPECT = 4 / 3;
const COL_GAP = 14;
const ZOOM_GESTURE_INTERVAL_MS = 120;
const COMPACT_THUMBNAIL_SIZE = 56;

type SizedAsset = {
  asset: ProjectGameAsset;
  previewSrc: string | null;
  aspect: number;
};

type JustifiedItem = SizedAsset & {
  width: number;
  height: number;
};

function resolveSizedAsset(asset: ProjectGameAsset, measuredAspects: Record<string, number>): SizedAsset {
  const width = asset.width;
  const height = asset.height;
  const metaAspect = width && height && width > 0 && height > 0 ? width / height : null;
  const aspect = measuredAspects[asset.id] ?? metaAspect ?? FALLBACK_ASPECT;
  return { asset, previewSrc: asset.previewUrl, aspect };
}

/** Pack items into rows like a desktop photo gallery (justified, no tall empty gaps). */
function buildJustifiedRows(
  items: SizedAsset[],
  containerWidth: number,
  targetRowHeight = getAdminAssetTargetRowHeight(DEFAULT_ASSET_GRID_SIZE_INDEX),
  gap = COL_GAP,
  listMode = false,
): JustifiedItem[][] {
  if (containerWidth <= 0 || items.length === 0) return [];

  if (listMode) {
    return items.map((item) => [{
      ...item,
      width: containerWidth,
      height: COMPACT_THUMBNAIL_SIZE,
    }]);
  }

  const rows: JustifiedItem[][] = [];
  let current: SizedAsset[] = [];
  let aspectSum = 0;

  const flush = (stretch: boolean) => {
    if (!current.length) return;
    const gaps = gap * (current.length - 1);
    const available = Math.max(containerWidth - gaps, 1);
    const rowHeight = stretch
      ? available / aspectSum
      : Math.min(targetRowHeight, available / aspectSum);
    rows.push(
      current.map((item) => ({
        ...item,
        width: item.aspect * rowHeight,
        height: rowHeight,
      })),
    );
    current = [];
    aspectSum = 0;
  };

  for (const item of items) {
    const nextAspect = aspectSum + item.aspect;
    const nextWidth = nextAspect * targetRowHeight + gap * current.length;
    if (current.length > 0 && nextWidth > containerWidth) {
      flush(true);
    }
    current.push(item);
    aspectSum += item.aspect;
  }
  flush(false);
  return rows;
}

export function GameAssetsPage({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const category = parseGameAssetsCategoryParam(searchParams?.get('category'));
  const [selected, setSelected] = useState<ProjectGameAsset | null>(null);
  const [assetPendingRemoval, setAssetPendingRemoval] = useState<ProjectGameAsset | null>(null);
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set());
  const [contextAsset, setContextAsset] = useState<{ asset: ProjectGameAsset; x: number; y: number } | null>(null);
  const [measuredAspects, setMeasuredAspects] = useState<Record<string, number>>({});
  const gridRef = useRef<HTMLDivElement>(null);
  const lastZoomAtRef = useRef(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const [assetSizeIndex, setAssetSizeIndex] = useState<AssetGridSizeIndex>(
    DEFAULT_ASSET_GRID_SIZE_INDEX,
  );
  const listMode = isAssetGridListMode(assetSizeIndex);
  const targetRowHeight = getAdminAssetTargetRowHeight(assetSizeIndex);

  const assetsQuery = useQuery<ApiResponse>({
    queryKey: ['project-game-assets', projectId],
    queryFn: async () => {
      const response = await fetch(`/api/projects/${projectId}/game-assets`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Unable to load game assets');
      return response.json() as Promise<ApiResponse>;
    },
    staleTime: 10_000,
  });
  const assets = useMemo(
    () => (assetsQuery.data?.assets ?? []).filter((asset) => !removedIds.has(asset.id)),
    [assetsQuery.data?.assets, removedIds],
  );
  const filtered = useMemo(() => {
    return assets.filter((asset) => category === 'all' || asset.category === category);
  }, [assets, category]);

  const sized = useMemo(
    () => filtered.map((asset) => resolveSizedAsset(asset, measuredAspects)),
    [filtered, measuredAspects],
  );

  useLayoutEffect(() => {
    const node = gridRef.current;
    if (!node) return;
    const update = () => setContainerWidth(node.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const rows = useMemo(
    () => buildJustifiedRows(sized, containerWidth, targetRowHeight, COL_GAP, listMode),
    [sized, containerWidth, listMode, targetRowHeight],
  );

  useEffect(() => {
    const element = gridRef.current;
    if (!element) return;

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();

      const now = Date.now();
      if (now - lastZoomAtRef.current < ZOOM_GESTURE_INTERVAL_MS) return;
      lastZoomAtRef.current = now;
      setAssetSizeIndex((current) => nextAssetGridSize(current, event.deltaY));
    };

    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => element.removeEventListener('wheel', handleWheel);
  }, []);

  const handleMeasuredAspect = useCallback((assetId: string, aspect: number) => {
    setMeasuredAspects((prev) => {
      const existing = prev[assetId];
      if (existing && Math.abs(existing - aspect) < 0.01) return prev;
      return { ...prev, [assetId]: aspect };
    });
  }, []);

  useEffect(() => {
    if (!selected) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected]);

  useEffect(() => {
    if (!contextAsset) return;
    const dismiss = () => setContextAsset(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    window.addEventListener('click', dismiss);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', dismiss);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [contextAsset]);

  const removeAsset = useCallback(async (asset: ProjectGameAsset) => {
    try {
      const response = await fetch(`/api/projects/${projectId}/game-assets`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ assetId: asset.id }),
      });
      if (!response.ok) throw new Error('Unable to remove asset');
      setRemovedIds((current) => new Set(current).add(asset.id));
      queryClient.setQueryData<ApiResponse>(['project-game-assets', projectId], (current) => current
        ? { ...current, assets: current.assets.filter((item) => item.id !== asset.id) }
        : current);
      setSelected((current) => current?.id === asset.id ? null : current);
    } catch {
      return;
    }
  }, [projectId, queryClient]);

  const selectedPreview = useMemo(() => {
    if (!selected) return null;
    return resolveSizedAsset(selected, measuredAspects).previewSrc;
  }, [selected, measuredAspects]);

  return (
    <div className={styles.page} data-testid="game-assets-page">
      <div className={styles.workspace}>
        <section className={styles.fileArea} aria-label="Game asset files">
          {assetsQuery.isLoading ? <div className={styles.state}><Spin /><span>Loading project assets…</span></div> : null}
          {assetsQuery.isError ? (
            <div className={styles.state}>
              <span>We couldn’t load the project assets.</span>
              <Button onClick={() => void assetsQuery.refetch()}>Try again</Button>
            </div>
          ) : null}
          {!assetsQuery.isLoading && !assetsQuery.isError && filtered.length === 0 ? (
            <div className={styles.empty}>
              <FileImageOutlined />
              <strong>No assets in this view</strong>
              <span>Generated materials will appear here as soon as they are available.</span>
            </div>
          ) : null}
          <div
            className={`${styles.grid} ${listMode ? styles.gridList : ''}`}
            ref={gridRef}
            data-testid="game-assets-grid"
            data-asset-layout={listMode ? 'list' : 'grid'}
          >
            {rows.map((row, rowIndex) => (
              <div className={styles.row} key={`row-${rowIndex}`} data-asset-row>
                {row.map((item) => (
                  <AssetCard
                    key={item.asset.id}
                    item={item}
                    selected={selected?.id === item.asset.id}
                    onSelect={() => setSelected(item.asset)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setContextAsset({ asset: item.asset, x: event.clientX, y: event.clientY });
                    }}
                    onMeasuredAspect={handleMeasuredAspect}
                    listMode={listMode}
                  />
                ))}
              </div>
            ))}
          </div>
          {contextAsset ? (
            <div
              role="menu"
              className={styles.contextMenu}
              style={{ left: Math.max(0, Math.min(contextAsset.x, window.innerWidth - 128)), top: Math.max(0, Math.min(contextAsset.y, window.innerHeight - 44)) }}
              onMouseLeave={() => setContextAsset(null)}
            >
              <button
                type="button"
                role="menuitem"
                className={styles.contextMenuItem}
                onClick={() => {
                  const asset = contextAsset.asset;
                  setContextAsset(null);
                  setAssetPendingRemoval(asset);
                }}
              >
                Delete
              </button>
            </div>
          ) : null}
          <DeleteConfirmDialog
            open={!!assetPendingRemoval}
            title="Confirm deletion"
            content={assetPendingRemoval
              ? `Remove "${assetPendingRemoval.name}" from this project's ${GAME_ASSETS_DISPLAY_NAME} library? This does not delete the original resource.`
              : ''}
            onConfirm={() => {
              const asset = assetPendingRemoval;
              setAssetPendingRemoval(null);
              if (asset) void removeAsset(asset);
            }}
            onCancel={() => setAssetPendingRemoval(null)}
          />
          <div className={styles.zoomControls} aria-label="Asset size" data-testid="asset-size-controls">
            <button
              type="button"
              className={styles.zoomButton}
              aria-label="Decrease asset size"
              title="Decrease asset size"
              disabled={assetSizeIndex === 0}
              onClick={() => setAssetSizeIndex((current) => Math.max(0, current - 1))}
            >
              -
            </button>
            <span className={styles.zoomValue}>{ASSET_GRID_SIZES[assetSizeIndex]?.label}</span>
            <button
              type="button"
              className={styles.zoomButton}
              aria-label="Increase asset size"
              title="Increase asset size"
              disabled={assetSizeIndex === ASSET_GRID_SIZES.length - 1}
              onClick={() =>
                setAssetSizeIndex((current) =>
                  Math.min(ASSET_GRID_SIZES.length - 1, current + 1),
                )
              }
            >
              +
            </button>
          </div>
        </section>

        {selected ? (
          <AssetDetail
            asset={selected}
            previewSrc={selectedPreview}
            onClose={() => setSelected(null)}
          />
        ) : null}
      </div>
    </div>
  );
}

function AssetCard({
  item,
  selected,
  onSelect,
  onContextMenu,
  onMeasuredAspect,
  listMode,
}: {
  item: JustifiedItem;
  selected: boolean;
  onSelect: () => void;
  onContextMenu: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onMeasuredAspect: (assetId: string, aspect: number) => void;
  listMode: boolean;
}) {
  return (
    <button
      type="button"
      className={`${styles.card} ${listMode ? styles.listCard : ''} ${selected ? styles.cardSelected : ''}`}
      onClick={onSelect}
      onContextMenu={onContextMenu}
      style={{ width: item.width, flex: `0 0 ${item.width}px` }}
      aria-pressed={selected}
      data-asset-card
    >
      <div
        className={styles.thumbnail}
        style={listMode
          ? { width: COMPACT_THUMBNAIL_SIZE, height: COMPACT_THUMBNAIL_SIZE }
          : { width: item.width, height: item.height }}
      >
        {item.previewSrc && isImage(item.asset) ? (
          // User-uploaded object URLs are not covered by a trusted Next Image remote pattern.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.previewSrc}
            alt=""
            onLoad={(event) => {
              const img = event.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                onMeasuredAspect(item.asset.id, img.naturalWidth / img.naturalHeight);
              }
            }}
          />
        ) : (
          <FileOutlined className={styles.thumbnailFallback} />
        )}
      </div>
      <div className={styles.cardBody}>
        <strong className={styles.cardTitle} title={item.asset.name}>{item.asset.name}</strong>
      </div>
    </button>
  );
}

function AssetDetail({
  asset,
  previewSrc,
  onClose,
}: {
  asset: ProjectGameAsset;
  previewSrc: string | null;
  onClose: () => void;
}) {
  const fields: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: 'Source', value: asset.source },
    { label: 'Status', value: statusLabel(asset.status) },
    { label: 'Format', value: `${asset.format.toUpperCase()} · ${formatBytes(asset.fileSize)}` },
    {
      label: 'Dimensions',
      value: asset.width && asset.height ? `${asset.width} × ${asset.height}` : '—',
    },
    { label: 'SHA-256', value: asset.sha256 ?? '—', mono: true },
    { label: 'Stable ID', value: asset.id, mono: true },
  ];

  return (
    <aside className={styles.detailDrawer} role="dialog" aria-label="Asset detail">
      <PanelHeader title={asset.name} onClose={onClose} closeLabel="Close" />
      <div className={styles.detailDrawerBody}>
        <div className={styles.detailDrawerField}>
          <div className={styles.detailDrawerFieldHeader}>
            <label className={styles.detailDrawerLabel}>Preview</label>
          </div>
          <div className={styles.detailPreview}>
            {previewSrc && isImage(asset) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewSrc} alt={asset.name} />
            ) : previewSrc && isVideo(asset) ? (
              <video src={previewSrc} controls preload="metadata" />
            ) : previewSrc && isAudio(asset) ? (
              <audio src={previewSrc} controls preload="metadata" />
            ) : (
              <>
                <FileOutlined />
                <span>{previewSrc ? 'Download to open this asset' : 'Preview unavailable'}</span>
              </>
            )}
          </div>
          {previewSrc && !isImage(asset) ? (
            <button
              type="button"
              onClick={() => void saveUrl(previewSrc, asset.name, asset.mimeType ?? undefined)
                .catch((downloadError) => showErrorToast(
                  downloadError instanceof Error ? downloadError.message : 'Download failed',
                ))}
            >
              <DownloadOutlined /> Download
            </button>
          ) : null}
        </div>
        {fields.map((field) => (
          <div key={field.label} className={styles.detailDrawerField}>
            <div className={styles.detailDrawerFieldHeader}>
              <label className={styles.detailDrawerLabel}>{field.label}</label>
            </div>
            <div className={styles.detailDrawerValue}>
              <span className={field.mono ? styles.mono : undefined}>{field.value}</span>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
