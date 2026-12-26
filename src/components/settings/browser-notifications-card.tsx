"use client";
import {DeviceNotifications} from "@/components/notifications/device-notifications";
export function BrowserNotificationsCard({className}:{className?:string}) {
  return <DeviceNotifications className={className}/>;
}
