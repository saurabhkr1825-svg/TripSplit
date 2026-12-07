import React from 'react';

export const SkeletonBlock: React.FC<{ className?: string }> = ({
  className = '',
}) => (
  <div className={`skeleton-shimmer rounded-lg ${className}`} aria-hidden="true" />
);

export const DashboardSkeleton: React.FC = () => {
  return (
    <div className="space-y-6" aria-label="Loading workspace">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3"
          >
            <SkeletonBlock className="h-3.5 w-24" />
            <SkeletonBlock className="h-8 w-32" />
            <SkeletonBlock className="h-3 w-40" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4"
            >
              <div className="flex justify-between">
                <SkeletonBlock className="h-5 w-48" />
                <SkeletonBlock className="h-5 w-20 rounded-full" />
              </div>
              <SkeletonBlock className="h-4 w-64" />
              <SkeletonBlock className="h-2.5 w-full rounded-full" />
            </div>
          ))}
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
          <SkeletonBlock className="h-5 w-36" />
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <SkeletonBlock className="h-8 w-8 rounded-full shrink-0" />
              <div className="flex-1 space-y-1.5">
                <SkeletonBlock className="h-3.5 w-full" />
                <SkeletonBlock className="h-3 w-24" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const TripsPageSkeleton: React.FC = () => (
  <div className="space-y-6" aria-label="Loading trips">
    <div className="flex items-center justify-between gap-4 flex-wrap">
      <div className="space-y-2">
        <SkeletonBlock className="h-7 w-64" />
        <SkeletonBlock className="h-4 w-80" />
      </div>
      <div className="flex gap-2">
        <SkeletonBlock className="h-9 w-28" />
        <SkeletonBlock className="h-9 w-32" />
      </div>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {[1, 2, 3].map((i) => (
        <div
          key={i}
          className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4"
        >
          <SkeletonBlock className="h-5 w-44" />
          <SkeletonBlock className="h-3.5 w-32" />
          <SkeletonBlock className="h-2.5 w-full rounded-full" />
          <div className="flex justify-between pt-2">
            <SkeletonBlock className="h-6 w-20 rounded-full" />
            <SkeletonBlock className="h-6 w-16" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const TripWorkspaceSkeleton: React.FC = () => (
  <div className="space-y-6" aria-label="Loading trip workspace">
    <SkeletonBlock className="h-4 w-28" />
    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 space-y-4">
      <div className="flex justify-between items-start gap-4 flex-wrap">
        <div className="space-y-2">
          <SkeletonBlock className="h-7 w-64" />
          <SkeletonBlock className="h-4 w-48" />
        </div>
        <SkeletonBlock className="h-14 w-52 rounded-xl" />
      </div>
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 space-y-3">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="bg-white rounded-xl border border-[#E2E8F0] p-4 space-y-2"
          >
            <SkeletonBlock className="h-4 w-48" />
            <SkeletonBlock className="h-3.5 w-64" />
          </div>
        ))}
      </div>
      <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E8F0] p-4">
        <SkeletonBlock className="h-80 w-full rounded-xl" />
      </div>
    </div>
  </div>
);

export const ExpensesPageSkeleton: React.FC = () => (
  <div className="space-y-6" aria-label="Loading expenses">
    <div className="flex justify-between items-center gap-4 flex-wrap">
      <div className="space-y-2">
        <SkeletonBlock className="h-7 w-56" />
        <SkeletonBlock className="h-4 w-72" />
      </div>
      <SkeletonBlock className="h-9 w-32" />
    </div>
    <div className="flex gap-2">
      {[1, 2, 3].map((i) => (
        <SkeletonBlock key={i} className="h-9 w-28 rounded-xl" />
      ))}
    </div>
    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
      {[1, 2, 3, 4].map((i) => (
        <SkeletonBlock key={i} className="h-12 w-full rounded-xl" />
      ))}
    </div>
  </div>
);

export const AnalyticsPageSkeleton: React.FC = () => (
  <div className="space-y-6" aria-label="Loading analytics">
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2"
        >
          <SkeletonBlock className="h-3.5 w-24" />
          <SkeletonBlock className="h-7 w-28" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
        <SkeletonBlock className="h-56 w-full rounded-xl" />
      </div>
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
        <SkeletonBlock className="h-56 w-full rounded-xl" />
      </div>
    </div>
  </div>
);
