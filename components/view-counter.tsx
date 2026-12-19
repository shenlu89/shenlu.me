"use client";
import type { NextPage } from "next";
import { HiOutlineEyeSlash } from "react-icons/hi2";
import useSWR from "swr";
import fetcher from "@/lib/fetcher";
import type { Slug, Views } from "@/lib/types";

const ViewCounter: NextPage<Slug> = ({ slug, method }) => {
	if (process.env.NODE_ENV !== "production") return <>0 views</>;
	const { data, isLoading } = useSWR<Views>(
		`/api/views/${slug}`,
		(url: string) => fetcher(url, { method }),
	);

	return (
		<span className="flex items-center justify-end">
			{isLoading ? (
				<HiOutlineEyeSlash className="w-4 h-4 mr-1" />
			) : (
				data?.total || 0
			)}
			{" views"}
		</span>
	);
};

export default ViewCounter;
