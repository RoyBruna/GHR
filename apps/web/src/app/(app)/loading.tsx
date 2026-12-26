export default function AppLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Cargando vista">
      <div className="space-y-2">
        <div className="h-6 w-52 animate-pulse rounded-[2px] bg-[#E9ECEF]" />
        <div className="h-4 w-80 animate-pulse rounded-[2px] bg-[#F1F3F5]" />
      </div>

      <div className="grid grid-cols-1 border border-[#DEE2E6] bg-white sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="space-y-2 border-b border-[#DEE2E6] p-4 sm:border-r lg:border-b-0"
          >
            <div className="h-3 w-24 animate-pulse rounded-[2px] bg-[#F1F3F5]" />
            <div className="h-6 w-16 animate-pulse rounded-[2px] bg-[#E9ECEF]" />
            <div className="h-3 w-32 animate-pulse rounded-[2px] bg-[#F1F3F5]" />
          </div>
        ))}
      </div>

      <div className="rounded-[4px] border border-[#DEE2E6] bg-white">
        <div className="border-b border-[#DEE2E6] bg-[#F8F9FA] px-4 py-3">
          <div className="h-4 w-48 animate-pulse rounded-[2px] bg-[#E9ECEF]" />
        </div>
        <div className="divide-y divide-[#E9ECEF]">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="flex h-[38px] items-center justify-between px-4">
              <div className="h-3.5 w-1/3 animate-pulse rounded-[2px] bg-[#F1F3F5]" />
              <div className="h-3.5 w-20 animate-pulse rounded-[2px] bg-[#F1F3F5]" />
              <div className="h-4 w-24 animate-pulse rounded-[2px] bg-[#E9ECEF]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
