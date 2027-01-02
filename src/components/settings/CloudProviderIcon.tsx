import boxIcon from "@/assets/cloud/box.svg";
import driveIcon from "@/assets/cloud/drive.svg";
import dropboxIcon from "@/assets/cloud/dropbox.svg";
import megaIcon from "@/assets/cloud/mega.svg";
import onedriveIcon from "@/assets/cloud/onedrive.svg";
import pcloudIcon from "@/assets/cloud/pcloud.svg";
import s3Icon from "@/assets/cloud/s3.svg";
import webdavIcon from "@/assets/cloud/webdav.svg";

const ICON_MAP: Record<string, string> = {
  drive: driveIcon,
  onedrive: onedriveIcon,
  dropbox: dropboxIcon,
  pcloud: pcloudIcon,
  box: boxIcon,
  mega: megaIcon,
  s3: s3Icon,
  webdav: webdavIcon,
};

interface CloudProviderIconProps {
  provider: string;
  size?: number;
  className?: string;
}

export function CloudProviderIcon({
  provider,
  size = 24,
  className = "",
}: CloudProviderIconProps) {
  const src = ICON_MAP[provider] ?? webdavIcon;
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      draggable={false}
      style={{ width: size, height: size }}
      className={`shrink-0 object-contain select-none ${className}`}
    />
  );
}
