import type { Metadata } from "next";
import { PageHeader } from "@/components/dashboard/page-header";
import { Overview } from "@/components/dashboard/overview";

export const metadata: Metadata = { title: "Overview" };

export default function DashboardPage() {
  return (
    <>
      <PageHeader eyebrow="Overview" title={<>Your <em className="text-go">watch</em></>} />
      <Overview />
    </>
  );
}
