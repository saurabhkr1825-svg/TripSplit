// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { Trip } from '../types';

const mockInvalidateSize = vi.fn();
const mockFitBounds = vi.fn();
const mockSetView = vi.fn();
const mockPanTo = vi.fn();
const mockGetBounds = vi.fn(() => ({
  contains: () => true,
}));
const mockContainer = document.createElement('div');
const mockGetContainer = vi.fn(() => mockContainer);

const mockMapInstance = {
  invalidateSize: mockInvalidateSize,
  fitBounds: mockFitBounds,
  setView: mockSetView,
  panTo: mockPanTo,
  getBounds: mockGetBounds,
  getContainer: mockGetContainer,
};

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="mock-leaflet-map">{children}</div>
  ),
  TileLayer: () => null,
  Polyline: () => null,
  Marker: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  Popup: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  useMap: () => mockMapInstance,
  useMapEvents: () => null,
}));

import { InteractiveRouteMap } from '../components/trips/InteractiveRouteMap';

const sampleTrip: Trip = {
  id: 'trip-map-test',
  title: 'Swiss Loop',
  subtitle: 'Zurich to Lucerne',
  region: 'Switzerland',
  mapTheme: 'alpine',
  startDate: '2026-08-01',
  endDate: '2026-08-03',
  status: 'active',
  baseCurrency: 'CHF',
  budget: 1500,
  memberIds: ['m1'],
  accentColor: '#3B5BDB',
  days: [{ date: '2026-08-01', label: 'Day 1', summary: 'Arrival' }],
  stops: [
    {
      id: 'stop-1',
      dayIndex: 0,
      order: 0,
      title: 'Zurich HB',
      category: 'transit',
      address: 'Bahnhofplatz, Zurich',
      arrivalTime: '09:00',
      departureTime: '10:00',
      lat: 47.3779,
      lng: 8.5402,
      transitToNext: {
        mode: 'drive',
        durationLabel: '50m',
        distanceLabel: '52 km',
      },
    },
    {
      id: 'stop-2',
      dayIndex: 0,
      order: 1,
      title: 'Lucerne Chapel',
      category: 'activity',
      address: 'Kapellbrucke, Lucerne',
      arrivalTime: '11:00',
      departureTime: '13:00',
      lat: 47.0516,
      lng: 8.3075,
    },
  ],
  logistics: [],
  checklist: [],
};

describe('P0-1 & P0-2 UI fixes regression suite', () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    globalThis.ResizeObserver = originalResizeObserver;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
  });

  it('renders Modal via portal directly into document.body outside transformed page containers and preserves accessibility & close behavior', () => {
    const onClose = vi.fn();

    render(
      <div data-testid="app-shell">
        <header data-testid="sticky-header" className="sticky top-0 z-20">
          Header
        </header>
        <div data-testid="animated-page" className="animate-fade-in">
          <Modal open={true} onClose={onClose} title="Audit Portal Modal">
            <p>Modal content inside portal</p>
          </Modal>
        </div>
      </div>
    );

    const animatedPage = screen.getByTestId('animated-page');
    expect(animatedPage.querySelector('[role="dialog"]')).toBeNull();

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(dialog.closest('[data-testid="animated-page"]')).toBeNull();
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    const titleId = dialog.getAttribute('aria-labelledby');
    expect(titleId).toBeTruthy();
    expect(document.getElementById(titleId!)).toHaveTextContent(
      'Audit Portal Modal'
    );

    // Clicking inside dialog does not dismiss
    fireEvent.click(screen.getByText('Modal content inside portal'));
    expect(onClose).not.toHaveBeenCalled();

    // Clicking backdrop dismisses (role="dialog" is the portal overlay container)
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Pressing Escape dismisses
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('observes map container size transitions across Timeline -> Map -> Timeline -> Map and cleans up on unmount', () => {
    let observerCallback: ResizeObserverCallback | null = null;
    const observeSpy = vi.fn();
    const disconnectSpy = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observerCallback = cb;
      }
      observe = observeSpy;
      unobserve = vi.fn();
      disconnect = disconnectSpy;
    }

    globalThis.ResizeObserver =
      MockResizeObserver as unknown as typeof ResizeObserver;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = vi.fn();

    let rect = { width: 0, height: 0 };
    Object.defineProperty(mockContainer, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        width: rect.width,
        height: rect.height,
        top: 0,
        left: 0,
        bottom: rect.height,
        right: rect.width,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });

    const { unmount } = render(
      <InteractiveRouteMap
        trip={sampleTrip}
        selectedDayIndex="all"
        activeStopId={null}
        onSelectStop={vi.fn()}
      />
    );

    expect(observeSpy).toHaveBeenCalledWith(mockContainer);
    expect(observerCallback).not.toBeNull();

    const triggerResize = (width: number, height: number) => {
      rect = { width, height };
      observerCallback!(
        [
          {
            target: mockContainer,
            contentRect: {
              width,
              height,
              top: 0,
              left: 0,
              bottom: height,
              right: width,
              x: 0,
              y: 0,
              toJSON: () => ({}),
            },
          } as unknown as ResizeObserverEntry,
        ],
        {} as ResizeObserver
      );
    };

    mockInvalidateSize.mockClear();
    mockFitBounds.mockClear();

    // Timeline visible (map container 0x0): should not call invalidateSize
    triggerResize(0, 0);
    expect(mockInvalidateSize).not.toHaveBeenCalled();

    // Switch to Map (800x420): calls invalidateSize & refits stops
    triggerResize(800, 420);
    expect(mockInvalidateSize).toHaveBeenCalledTimes(1);
    expect(mockFitBounds).toHaveBeenCalledTimes(1);

    // Identical size notification: avoided repeated call
    triggerResize(800, 420);
    expect(mockInvalidateSize).toHaveBeenCalledTimes(1);

    // Switch back to Timeline (hidden 0x0) -> no extra call
    triggerResize(0, 0);
    expect(mockInvalidateSize).toHaveBeenCalledTimes(1);

    // Switch back to Map (800x420) -> calls invalidateSize & refits again
    triggerResize(800, 420);
    expect(mockInvalidateSize).toHaveBeenCalledTimes(2);
    expect(mockFitBounds).toHaveBeenCalledTimes(2);

    unmount();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });

  it('restores trigger focus when Modal closes and renders primary/secondary actions in EmptyState', () => {
    const primaryFn = vi.fn();
    const secondaryFn = vi.fn();

    const ModalFocusHarness: React.FC = () => {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Launch Dialog
          </button>
          <Modal open={open} onClose={() => setOpen(false)} title="Focus Check">
            <button type="button" onClick={() => setOpen(false)}>
              Confirm Inside
            </button>
          </Modal>
          <EmptyState
            icon={<span>Icon</span>}
            title="Start a Trip"
            description="Create a workspace or enter an invite code."
            actionLabel="Create Trip"
            onAction={primaryFn}
            secondaryActionLabel="Join via Code"
            onSecondaryAction={secondaryFn}
          />
        </div>
      );
    };

    render(<ModalFocusHarness />);
    const trigger = screen.getByRole('button', { name: 'Launch Dialog' });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(screen.getByRole('button', { name: 'Create Trip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Join via Code' }));
    expect(primaryFn).toHaveBeenCalledTimes(1);
    expect(secondaryFn).toHaveBeenCalledTimes(1);
  });

  it('retains input focus across parent re-renders and onClose changes while invoking the latest onClose on Escape', () => {
    const firstOnClose = vi.fn();
    const secondOnClose = vi.fn();
    let useLatestClose = false;

    const ModalInputHarness: React.FC = () => {
      const [open, setOpen] = React.useState(false);
      const [value, setValue] = React.useState('');
      const [, setRenderCount] = React.useState(0);

      // Fresh inline function reference on every render
      const handleClose = () => {
        if (useLatestClose) {
          secondOnClose();
        } else {
          firstOnClose();
        }
        setOpen(false);
      };

      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Input Modal
          </button>
          <button type="button" onClick={() => setRenderCount((n) => n + 1)}>
            Trigger Parent Rerender
          </button>
          <Modal open={open} onClose={handleClose} title="Input Focus Modal">
            <label htmlFor="modal-name-input">Stop Name</label>
            <input
              id="modal-name-input"
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </Modal>
        </div>
      );
    };

    render(<ModalInputHarness />);
    const trigger = screen.getByRole('button', { name: 'Open Input Modal' });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    // 1. Opening a modal moves focus into it
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);

    // 2. Typing into an input retains focus after controlled state / parent re-renders
    const input = screen.getByLabelText('Stop Name') as HTMLInputElement;
    input.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'Z' } });
    expect(input.value).toBe('Z');
    expect(document.activeElement).toBe(input);

    // 3. Changing onClose callback reference via parent re-render does not steal focus
    useLatestClose = true;
    fireEvent.change(input, { target: { value: 'Zurich' } });
    expect(input.value).toBe('Zurich');
    expect(document.activeElement).toBe(input);

    // 4. Escape invokes the latest onClose callback and closes the dialog
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(firstOnClose).not.toHaveBeenCalled();
    expect(secondOnClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // 5. Closing the modal restores focus to the trigger
    expect(document.activeElement).toBe(trigger);
  });

  it('does not repeatedly call focus on Modal panel when onClose prop identity changes across re-renders', () => {
    const firstOnClose = vi.fn();
    const secondOnClose = vi.fn();

    const trigger = document.createElement('button');
    trigger.textContent = 'External Trigger';
    document.body.appendChild(trigger);
    trigger.focus();

    const { rerender, unmount } = render(
      <Modal open={true} onClose={firstOnClose} title="Stable Focus Panel">
        <input aria-label="Edited field" defaultValue="hello" />
      </Modal>
    );

    const input = screen.getByLabelText('Edited field');
    const panel = screen.getByRole('dialog').firstElementChild as HTMLElement;
    const panelFocusSpy = vi.spyOn(panel, 'focus');

    input.focus();
    expect(document.activeElement).toBe(input);

    rerender(
      <Modal open={true} onClose={secondOnClose} title="Stable Focus Panel">
        <input aria-label="Edited field" defaultValue="hello" />
      </Modal>
    );

    expect(panelFocusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(firstOnClose).not.toHaveBeenCalled();
    expect(secondOnClose).toHaveBeenCalledTimes(1);

    rerender(
      <Modal open={false} onClose={secondOnClose} title="Stable Focus Panel">
        <input aria-label="Edited field" defaultValue="hello" />
      </Modal>
    );
    expect(document.activeElement).toBe(trigger);

    unmount();
    trigger.remove();
  });
});
