"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import styles from "./AdminDashboard.module.css";
import { getSession, logout, type Session } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { SESSION_EXPIRED_EVENT } from "@/lib/api/token";
import ChangePasswordForm from "./ChangePasswordForm";
import AvailabilityCalendar from "./admin/AvailabilityCalendar";
import BookingsQueue from "./admin/BookingsQueue";
import ChangePasswordModal from "./admin/ChangePasswordModal";
import DriverManagement from "./admin/DriverManagement";
import RoutePricing from "./admin/RoutePricing";
import SurchargeEditor from "./admin/SurchargeEditor";
import UserManagement from "./admin/UserManagement";
import VehicleManagement from "./admin/VehicleManagement";
import { PanelHead, badgeClass } from "./admin/ui";
import { highSeasonRows, modalForms, notificationTemplates, type ModalKind } from "@/lib/adminData";

type PanelId =
  | "bookings"
  | "availability"
  | "drivers"
  | "vehicles"
  | "routes"
  | "surcharge"
  | "highseason"
  | "notifications"
  | "users";

interface NavItem {
  id: PanelId;
  label: string;
  icon: JSX.Element;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Operations",
    items: [
      {
        id: "bookings",
        label: "Bookings Queue",
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        ),
      },
      {
        id: "availability",
        label: "Availability",
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.8" />
            <path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        ),
      },
    ],
  },
  {
    label: "Fleet",
    items: [
      {
        id: "drivers",
        label: "Driver Management",
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.8" />
            <path d="M5 20c1.2-3.8 4-5.6 7-5.6s5.8 1.8 7 5.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        ),
      },
      {
        id: "vehicles",
        label: "Vehicle Management",
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 16V11l2-5h12l2 5v5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="7.5" cy="16.5" r="1.6" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="16.5" cy="16.5" r="1.6" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        ),
      },
    ],
  },
  {
    label: "Pricing",
    items: [
      {
        id: "routes",
        label: "Route Pricing",
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="6" cy="18" r="2.2" stroke="currentColor" strokeWidth="1.8" />
            <circle cx="18" cy="6" r="2.2" stroke="currentColor" strokeWidth="1.8" />
            <path
              d="M8.2 18H15a3 3 0 000-6H9a3 3 0 010-6h6.8"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        ),
      },
      {
        id: "surcharge",
        label: "Surcharge",
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M5 5l14 14M8 6.5a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zM19 17.5a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        ),
      },
      {
        id: "highseason",
        label: "High-Season Rates",
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 3v3M12 18v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M3 12h3M18 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <circle cx="12" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        ),
      },
    ],
  },
  {
    label: "System",
    items: [
      {
        id: "notifications",
        label: "Notification Templates",
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 3a5 5 0 015 5v3.5l1.6 3.1a1 1 0 01-.9 1.4H6.3a1 1 0 01-.9-1.4L7 11.5V8a5 5 0 015-5zM9.5 19a2.5 2.5 0 005 0"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ),
      },
      {
        id: "users",
        label: "User Management",
        icon: (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="9" cy="8" r="3" stroke="currentColor" strokeWidth="1.8" />
            <path d="M3 20c.9-3.4 3.2-5 6-5s5.1 1.6 6 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <path
              d="M16 5.2c1.4.4 2.4 1.7 2.4 3.2 0 1.5-1 2.8-2.4 3.2M18.5 20c-.5-2-1.5-3.5-3-4.4"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        ),
      },
    ],
  },
];

const PANEL_META: Record<PanelId, { title: string; description: string; action?: { label: string; kind: ModalKind } }> = {
  bookings: {
    title: "Bookings Queue",
    description:
      "Every reservation from customer request through confirmation – review, quote, and act from one place.",
  },
  availability: {
    title: "Availability",
    description: "The week's confirmed trips on a calendar, for the whole fleet or one vehicle or driver.",
  },
  // Live panels (data from the API): they render their own head and "Add" action.
  drivers: {
    title: "Driver Management",
    description: "Driver roster, contact details, and current assignment status.",
  },
  vehicles: {
    title: "Vehicle Management",
    description: "Fleet records – type, plate, capacity, and current condition.",
  },
  routes: {
    title: "Route Pricing",
    description: "Base fare for each airport and area (Standard car), from the service price list. Before 10% consumption tax.",
  },
  surcharge: {
    title: "Surcharge",
    description: "Additional costs added on top of the route fare, from the service price list. Before 10% consumption tax.",
  },
  highseason: {
    title: "High-Season Rates",
    description: "Date-range rate adjustments for peak travel periods.",
    action: { label: "+ Add Period", kind: "highseason" },
  },
  notifications: {
    title: "Notification Templates",
    description: "Email and WhatsApp message templates – edit wording without touching code.",
    action: { label: "+ Add Template", kind: "template" },
  },
  users: {
    title: "User Management",
    description: "Who can sign in to this admin, and whether they are an admin or staff.",
  },
};

const LIVE_PANELS: ReadonlySet<PanelId> = new Set([
  "bookings",
  "availability",
  "drivers",
  "vehicles",
  "routes",
  "surcharge",
  "users",
]);

// Hidden from staff (the API refuses them too).
const ADMIN_ONLY_PANELS: ReadonlySet<PanelId> = new Set(["users"]);

const ROLE_LABEL = { admin: "Admin", staff: "Staff" } as const;

const LOGIN_URL = "/login?next=/admin";

export default function AdminDashboard() {
  const router = useRouter();
  // null while checking; the dashboard only renders once the API confirms the session.
  const [session, setSession] = useState<Session | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [activePanel, setActivePanel] = useState<PanelId>("bookings");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [modalKind, setModalKind] = useState<ModalKind | null>(null);
  const [editingTemplates, setEditingTemplates] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const templateRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // Signed in (or local development with AUTH_DISABLED)? Otherwise go to the sign-in page.
  useEffect(() => {
    getSession()
      .then(setSession)
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) router.replace(LOGIN_URL);
        else setSessionError(error instanceof Error ? error.message : "Couldn't check your session");
      });
  }, [router]);

  // A token that expires mid-session (12 h) is rejected by the API: back to sign-in.
  useEffect(() => {
    const onExpired = () => router.replace(`${LOGIN_URL}&expired=1`);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [router]);

  const signOut = () => {
    logout();
    router.replace("/login");
  };

  useEffect(() => {
    editingTemplates.forEach((id) => templateRefs.current[id]?.focus());
  }, [editingTemplates]);

  const showToast = (message: string) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2400);
  };

  const selectPanel = (id: PanelId) => {
    setActivePanel(id);
    setSidebarOpen(false);
    window.scrollTo(0, 0);
  };

  const toggleTemplateEdit = (id: string) => {
    setEditingTemplates((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        showToast("Template saved");
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const saveModal = () => {
    setModalKind(null);
    showToast("Saved – this is a mockup, no data is stored");
  };

  if (!session) {
    return (
      <div className={styles.sessionCheck} role={sessionError ? "alert" : "status"}>
        {sessionError ? (
          <>
            <p>Couldn&apos;t open the admin: {sessionError}</p>
            <button className={styles.btnSecondary} onClick={() => window.location.reload()}>
              Try again
            </button>
          </>
        ) : (
          <p>Checking your session…</p>
        )}
      </div>
    );
  }

  // A temporary password (new account or reset) must be replaced before anything else.
  if (session.mustChangePassword && !session.authDisabled) {
    return <ChangePasswordForm session={session} onChanged={setSession} onSignOut={signOut} />;
  }

  const isAdmin = session.role === "admin";
  const navGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => isAdmin || !ADMIN_ONLY_PANELS.has(item.id)),
  }));
  const meta = PANEL_META[activePanel];
  const modalConfig = modalKind ? modalForms[modalKind] : null;

  return (
    <div className={styles.app}>
      <header className={styles.topbar}>
        <div className={styles.brand}>
          <svg width="60" height="60" viewBox="0 0 60 60" fill="none" aria-hidden="true">
             <image href="/logo/goal-intl-logo.png" width="60" height="60"/>
          </svg>
          Goal International Co., Ltd
          <span className={styles.adminBadge}>Admin</span>
        </div>
        <div className={styles.userMenu}>
          {session.authDisabled ? (
            <span className={styles.userEmail}>Local development · no sign-in</span>
          ) : (
            <>
              <span className={styles.userEmail}>
                {session.fullName} <span className={styles.userRole}>· {ROLE_LABEL[session.role]}</span>
              </span>
              <button className={`${styles.signOut} ${styles.wideOnly}`} onClick={() => setChangingPassword(true)}>
                Change password
              </button>
              <button className={styles.signOut} onClick={signOut}>
                Sign out
              </button>
            </>
          )}
        </div>
        <button
          className={styles.hamburger}
          onClick={() => setSidebarOpen((open) => !open)}
          aria-label="Toggle menu"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className={styles.shellBody}>
        <aside className={`${styles.sidebar} ${sidebarOpen ? styles.sidebarOpen : ""}`}>
          {navGroups.map((group) => (
            <div key={group.label}>
              <div className={styles.navGroupLabel}>{group.label}</div>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  className={`${styles.navItem} ${activePanel === item.id ? styles.navItemActive : ""}`}
                  onClick={() => selectPanel(item.id)}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>
          ))}
          {!session.authDisabled && (
            // Phones: the header has no room for this, so it lives in the menu.
            <div className={styles.narrowOnly}>
              <div className={styles.navGroupLabel}>
                {session.fullName} · {ROLE_LABEL[session.role]}
              </div>
              <button
                className={styles.navItem}
                onClick={() => {
                  setSidebarOpen(false);
                  setChangingPassword(true);
                }}
              >
                Change password
              </button>
            </div>
          )}
        </aside>

        <main className={styles.content}>
          <section className={styles.panel} key={activePanel}>
            {!LIVE_PANELS.has(activePanel) && (
              <PanelHead
                title={meta.title}
                description={meta.description}
                action={
                  meta.action && (
                    <button className={styles.btnPrimary} onClick={() => setModalKind(meta.action!.kind)}>
                      {meta.action.label}
                    </button>
                  )
                }
              />
            )}

            {activePanel === "bookings" && (
              <BookingsQueue title={meta.title} description={meta.description} showToast={showToast} />
            )}

            {activePanel === "availability" && (
              <AvailabilityCalendar
                title={meta.title}
                description={meta.description}
                canEdit={isAdmin}
                showToast={showToast}
              />
            )}

            {activePanel === "drivers" && (
              <DriverManagement title={meta.title} description={meta.description} showToast={showToast} />
            )}

            {activePanel === "vehicles" && (
              <VehicleManagement title={meta.title} description={meta.description} showToast={showToast} />
            )}

            {activePanel === "routes" && (
              <RoutePricing title={meta.title} description={meta.description} showToast={showToast} canEdit={isAdmin} />
            )}

            {activePanel === "surcharge" && (
              <SurchargeEditor title={meta.title} description={meta.description} showToast={showToast} canEdit={isAdmin} />
            )}

            {activePanel === "highseason" && (
              <div className={styles.card}>
                <div className={styles.tableWrap}>
                  <table>
                    <thead>
                      <tr>
                        <th>Period</th>
                        <th>Dates</th>
                        <th>Rate adjustment</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {highSeasonRows.map((row) => (
                        <tr key={row.period}>
                          <td>{row.period}</td>
                          <td>{row.dates}</td>
                          <td>
                            <span className={badgeClass("accent")}>{row.adjustment}</span>
                          </td>
                          <td>
                            <div className={styles.rowActions}>
                              <button className={styles.iconBtn} onClick={() => setModalKind("highseason")}>
                                Edit
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activePanel === "notifications" && (
              <>
                {notificationTemplates.map((template) => {
                  const isEditing = editingTemplates.has(template.id);
                  return (
                    <div className={styles.templateCard} key={template.id}>
                      <div className={styles.templateHead}>
                        <h3>{template.name}</h3>
                        <div className={styles.channelTags}>
                          {template.channels.map((channel) => (
                            <span className={styles.channelTag} key={channel}>
                              {channel}
                            </span>
                          ))}
                        </div>
                      </div>
                      <textarea
                        className={styles.templateBody}
                        disabled={!isEditing}
                        defaultValue={template.body}
                        ref={(el) => {
                          templateRefs.current[template.id] = el;
                        }}
                      />
                      <div className={styles.varHint}>{template.hint}</div>
                      <div className={styles.saveRow} style={{ marginTop: 10 }}>
                        <button className={styles.btnSecondary} onClick={() => toggleTemplateEdit(template.id)}>
                          {isEditing ? "Save" : "Edit"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            {activePanel === "users" && isAdmin && (
              <UserManagement
                title={meta.title}
                description={meta.description}
                showToast={showToast}
                currentUserId={session.id}
              />
            )}
          </section>
        </main>
      </div>

      <div className={`${styles.modalOverlay} ${modalKind ? styles.modalOverlayShow : ""}`}>
        <div className={styles.modal}>
          <div className={styles.modalHead}>
            <h3>{modalConfig?.title ?? "Add"}</h3>
            <button className={styles.modalClose} onClick={() => setModalKind(null)} aria-label="Close">
              &times;
            </button>
          </div>
          <div>
            {modalConfig?.rows.map((row, rowIndex) => {
              const fields = Array.isArray(row) ? row : [row];
              const content = fields.map((fieldConfig) => (
                <div className={styles.field} key={fieldConfig.label}>
                  <label>{fieldConfig.label}</label>
                  {fieldConfig.type === "select" ? (
                    <select>
                      {fieldConfig.options.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  ) : fieldConfig.type === "textarea" ? (
                    <textarea placeholder={fieldConfig.placeholder} />
                  ) : (
                    <input type={fieldConfig.type} placeholder={fieldConfig.placeholder} />
                  )}
                </div>
              ));
              return Array.isArray(row) ? (
                <div className={styles.grid2} key={rowIndex}>
                  {content}
                </div>
              ) : (
                content
              );
            })}
          </div>
          <div className={styles.modalFoot}>
            <button className={styles.btnSecondary} onClick={() => setModalKind(null)}>
              Cancel
            </button>
            <button className={styles.btnPrimary} onClick={saveModal}>
              Save
            </button>
          </div>
        </div>
      </div>

      <ChangePasswordModal
        open={changingPassword}
        email={session.email}
        onClose={() => setChangingPassword(false)}
        onChanged={(next) => {
          setSession(next);
          setChangingPassword(false);
          showToast("Password changed. Other devices are signed out.");
        }}
      />

      <div className={`${styles.toast} ${toast ? styles.toastShow : ""}`}>{toast}</div>
    </div>
  );
}