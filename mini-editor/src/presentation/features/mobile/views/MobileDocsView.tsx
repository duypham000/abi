import React from "react";
import FileListPage from "@/presentation/features/files/pages/FileListPage/FileListPage";

export const MobileDocsView: React.FC = () => {
  return (
    <div className="w-full h-full p-2 sm:p-4 overflow-y-auto">
      <FileListPage />
    </div>
  );
};
