'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { RightOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminTabs } from '@/components/admin/AdminTabs';
import {
  ProjectIdentityFields,
  type ProjectIdentityDraft,
} from '@/components/projects/ProjectIdentityFields';
import { useAuth } from '@/lib/contexts/AuthContext';
import { useNavigation } from '@/lib/contexts/NavigationContext';
import { useProjectRoleQuery } from '@/lib/hooks/useProjectRoleQuery';
import { useSupabase } from '@/lib/SupabaseContext';
import { ROLE_PERMISSIONS } from '@/lib/types/collaboration';
import {
  readBillingPrefs,
  writeBillingPrefs,
  type AdminBillingPrefs,
} from '@/lib/adminPrefs/storage';
import { showErrorToast, showSuccessToast } from '@/lib/utils/toast';
import { validateName } from '@/lib/utils/nameValidation';
import { patchProjectFoundationCaches } from '@/lib/queryInvalidation';
import { updateProject, type Project } from '@/lib/services/projectService';
import styles from '@/components/admin/AdminPage.module.css';

type AdminSettingsPageProps = {
  projectId: string;
};

type PrefModal = 'billing' | null;

export function AdminSettingsPage({ projectId }: AdminSettingsPageProps) {
  const supabase = useSupabase();
  const queryClient = useQueryClient();
  const { setCurrentProjectName } = useNavigation();
  const { userProfile } = useAuth();
  const roleQuery = useProjectRoleQuery(projectId, userProfile?.id);
  const userRole = roleQuery.data?.role ?? null;
  const canEditProfile = userRole === 'admin';
  const canAccessCollaborators = userRole ? ROLE_PERMISSIONS[userRole].canInvite : false;
  const userId = userProfile?.id ?? '';

  const projectQuery = useQuery({
    queryKey: ['project', projectId, 'admin-settings'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('projects')
        .select('id, owner_id, name, description, genres, design_philosophies, created_at, updated_at')
        .eq('id', projectId)
        .single();
      if (error) throw error;
      return data as Project;
    },
    staleTime: 30_000,
  });

  const [projectDraft, setProjectDraft] = useState<ProjectIdentityDraft | null>(null);
  const [savingProject, setSavingProject] = useState(false);
  const [projectSaveError, setProjectSaveError] = useState<string | null>(null);
  const [prefModal, setPrefModal] = useState<PrefModal>(null);
  const [billing, setBilling] = useState<AdminBillingPrefs | null>(null);
  const [draftBilling, setDraftBilling] = useState<AdminBillingPrefs | null>(null);

  useEffect(() => {
    if (!userId) return;
    setBilling(readBillingPrefs(userId, projectId));
  }, [projectId, userId]);

  useEffect(() => {
    if (!projectQuery.data) return;
    setProjectDraft({
      name: projectQuery.data.name,
      description: projectQuery.data.description ?? '',
    });
    setProjectSaveError(null);
  }, [projectQuery.data]);

  const paymentEnabled = billing?.paymentEnabled ?? true;

  const normalizedProjectDraft = useMemo(() => projectDraft ? {
    name: projectDraft.name.trim(),
    description: projectDraft.description.trim(),
  } : null, [projectDraft]);

  const projectDirty = Boolean(projectQuery.data && normalizedProjectDraft && (
    normalizedProjectDraft.name !== projectQuery.data.name
    || normalizedProjectDraft.description !== (projectQuery.data.description ?? '')
  ));

  const saveProjectInformation = async () => {
    if (!canEditProfile || !projectQuery.data || !normalizedProjectDraft || !projectDirty) return;
    const validationError = validateName(normalizedProjectDraft.name);
    if (validationError) {
      setProjectSaveError(validationError);
      return;
    }
    setSavingProject(true);
    setProjectSaveError(null);
    try {
      const updated = await updateProject(supabase, projectId, {
        ...normalizedProjectDraft,
        genres: projectQuery.data.genres ?? [],
        designPhilosophies: projectQuery.data.design_philosophies ?? [],
        expectedUpdatedAt: projectQuery.data.updated_at,
      });
      patchProjectFoundationCaches(queryClient, updated);
      setCurrentProjectName(updated.name);
      setProjectDraft({
        name: updated.name,
        description: updated.description ?? '',
      });
      showSuccessToast('Project information saved');
      await projectQuery.refetch();
    } catch (error: unknown) {
      setProjectSaveError(error instanceof Error ? error.message : 'Failed to save project information');
    } finally {
      setSavingProject(false);
    }
  };

  const togglePayment = () => {
    if (!userId || !billing) return;
    const next = { ...billing, paymentEnabled: !billing.paymentEnabled };
    setBilling(next);
    writeBillingPrefs(userId, projectId, next);
    showSuccessToast(next.paymentEnabled ? 'Payment details enabled' : 'Payment details disabled');
  };

  const openBillingEditor = () => {
    if (!billing) return;
    setDraftBilling(billing);
    setPrefModal('billing');
  };

  const savePrefModal = () => {
    if (!userId) return;
    if (prefModal === 'billing' && draftBilling) {
      setBilling(draftBilling);
      writeBillingPrefs(userId, projectId, draftBilling);
      showSuccessToast('Payment details saved');
    }
    setPrefModal(null);
  };

  if (projectQuery.isLoading || roleQuery.isLoading) {
    return (
      <div className={styles.page} data-testid="admin-settings-page">
        <AdminTabs
          projectId={projectId}
          canManageCollaborators={canAccessCollaborators}
        />
        <div className={styles.loading}>Loading settings...</div>
      </div>
    );
  }

  return (
    <div className={styles.page} data-testid="admin-settings-page">
      <AdminTabs
        projectId={projectId}
        canManageCollaborators={canAccessCollaborators}
      />

      <section className={styles.section}>
        <h2 className={styles.sectionLabel}>Project profile</h2>
        {projectDraft ? (
          <form className={styles.projectProfileForm} onSubmit={(event) => {
            event.preventDefault();
            void saveProjectInformation();
          }}>
            <ProjectIdentityFields
              value={projectDraft}
              onChange={setProjectDraft}
              disabled={savingProject}
              readOnly={!canEditProfile}
            />
            {projectSaveError ? <div className={styles.projectFormError} role="alert">{projectSaveError}</div> : null}
            {canEditProfile ? (
              <div className={styles.projectFormActions}>
                <button
                  type="submit"
                  className={styles.modalPrimary}
                  disabled={!projectDirty || savingProject}
                >
                  {savingProject ? 'Saving...' : 'Save project information'}
                </button>
              </div>
            ) : null}
          </form>
        ) : <div className={styles.empty}>Project information unavailable.</div>}
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionLabel}>Project billing preferences</h2>
        <div className={styles.rows}>
          <div className={styles.row} role="group" aria-label="Payment details toggle">
            <div className={styles.rowText}>
              <span className={styles.rowTitle}>Payment details</span>
              <span className={styles.rowSubtitle}>
                Update the payment method and billing address on file.
              </span>
            </div>
            <button
              type="button"
              className={`${styles.toggle} ${paymentEnabled ? styles.toggleOn : ''}`}
              aria-pressed={paymentEnabled}
              aria-label="Toggle payment details"
              onClick={togglePayment}
            >
              <span className={styles.toggleThumb} />
            </button>
          </div>
          <button type="button" className={styles.row} onClick={openBillingEditor}>
            <div className={styles.rowText}>
              <span className={styles.rowTitle}>Payment details</span>
              <span className={styles.rowSubtitle}>
                Update the payment method and billing address on file.
              </span>
            </div>
            <span className={styles.rowAction}><RightOutlined /></span>
          </button>
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionLabel}>Account &amp; preferences</h2>
        <div className={styles.rows}>
          <Link href="/account" className={styles.row}>
            <div className={styles.rowText}>
              <span className={styles.rowTitle}>Account settings</span>
              <span className={styles.rowSubtitle}>
                Credits, storage, notifications, and privacy have moved to the avatar menu and apply across all projects.
              </span>
            </div>
            <span className={styles.rowAction}><RightOutlined /></span>
          </Link>
          <Link href="/billing" className={styles.row}>
            <div className={styles.rowText}>
              <span className={styles.rowTitle}>Plans &amp; billing</span>
              <span className={styles.rowSubtitle}>View account plans and upgrade options.</span>
            </div>
            <span className={styles.rowAction}><RightOutlined /></span>
          </Link>
        </div>
      </section>

      {prefModal && (
        <div className={styles.modalBackdrop} role="presentation" onClick={() => setPrefModal(null)}>
          <div
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-pref-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="admin-pref-modal-title" className={styles.modalTitle}>
              {prefModal === 'billing' && 'Payment details'}
            </h3>
            <div className={styles.modalBody}>
              {prefModal === 'billing' && draftBilling && (
                <>
                  <label className={styles.fieldLabel}>
                    Payment method
                    <input
                      className={styles.fieldInput}
                      value={draftBilling.methodLabel}
                      onChange={(e) =>
                        setDraftBilling({ ...draftBilling, methodLabel: e.target.value })
                      }
                      placeholder="Visa ending in 4242"
                    />
                  </label>
                  <label className={styles.fieldLabel}>
                    Billing address
                    <textarea
                      className={styles.fieldTextarea}
                      value={draftBilling.billingAddress}
                      onChange={(e) =>
                        setDraftBilling({ ...draftBilling, billingAddress: e.target.value })
                      }
                      placeholder="Street, city, postal code"
                    />
                  </label>
                </>
              )}
            </div>
            <div className={styles.modalActions}>
              <button type="button" className={styles.modalSecondary} onClick={() => setPrefModal(null)}>
                Cancel
              </button>
              <button type="button" className={styles.modalPrimary} onClick={savePrefModal}>
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
