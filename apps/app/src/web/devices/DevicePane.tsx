import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { Device, DeviceInput, DeviceList } from '@visor/shared/devices';
import { errorText } from '@visor/ui/api';
import { Button, IconButton, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { Bone } from '@visor/ui/Skeleton';
import { toast } from '@visor/ui/toast';
import {
  AlertCircle,
  Camera,
  ChevronDown,
  Home,
  Power,
  RotateCw,
  Smartphone,
  X,
} from 'lucide-react';
import { type FC, useEffect, useId, useState } from 'react';
import {
  Button as AriaButton,
  Header,
  Link,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
  Select,
  SelectValue,
} from 'react-aria-components';
import { useStore } from 'zustand';

import { SidePane } from '~/web/runs/side-panes/SidePane';

import { devicesQuery, useDeviceAction } from './api';
import { DeviceScreen } from './DeviceScreen';
import { DeviceMessage, DeviceShell, ScreenBones } from './DeviceShell';
import { createInputSender } from './input';
import { chooseDevice, closeDevice, devicePanels, useScreenShape } from './state';
import './assets/devices.css';

const PLATFORMS = [
  { platform: 'ios', label: 'iOS simulators' },
  { platform: 'android', label: 'Android emulators' },
] as const;

const DevicePicker: FC<{ devices: Device[]; selected: Device }> = ({ devices, selected }) => (
  <Select
    className="field device-picker"
    aria-label="Device"
    selectedKey={selected.id}
    onSelectionChange={(key) => {
      if (typeof key === 'string') chooseDevice(key);
    }}
  >
    <AriaButton className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </AriaButton>
    <Popover className="popover device-menu">
      <ListBox>
        {PLATFORMS.map(({ platform, label }) => {
          const listed = devices.filter((device) => device.platform === platform);

          return (
            listed.length > 0 && (
              <ListBoxSection key={platform}>
                <Header>{label}</Header>
                {listed.map((device) => (
                  <ListBoxItem key={device.id} id={device.id} textValue={device.name}>
                    <span className="device-option-name">{device.name}</span>
                    <span className="device-option-detail">
                      {device.booted ? `${device.version} · on` : device.version}
                    </span>
                  </ListBoxItem>
                ))}
              </ListBoxSection>
            )
          );
        })}
      </ListBox>
    </Popover>
  </Select>
);

// iOS simulators first, the one last shown, else the first that's on, else the first.
const pick = (devices: Device[], remembered?: string) =>
  devices.find((device) => device.id === remembered) ??
  devices.find((device) => device.booted) ??
  devices[0];

const noDevices = (tools: DeviceList['tools']) =>
  [tools.xcode.problem, tools.android.problem].filter(Boolean).join(' ');

type ToolsProps = { device: Device; send: (input: DeviceInput) => void };

const DeviceTools: FC<ToolsProps> = ({ device, send }) => {
  const shutdown = useDeviceAction('shutdown');
  const screenshot = `/api/devices/${encodeURIComponent(device.id)}/screenshot`;

  if (!device.booted) return null;

  return (
    <>
      <IconButton label="Home" onPress={() => send({ type: 'button', button: 'home' })}>
        <Home size={18} />
      </IconButton>
      {device.platform === 'ios' && (
        <IconButton label="Rotate" onPress={() => send({ type: 'rotate' })}>
          <RotateCw size={18} />
        </IconButton>
      )}
      <TooltipTrigger>
        <Link
          className="icon-button"
          href={screenshot}
          download={`${device.name}.png`}
          aria-label="Screenshot"
        >
          <Camera size={18} aria-hidden="true" />
        </Link>
        <Tooltip placement="bottom">Screenshot</Tooltip>
      </TooltipTrigger>
      <IconButton
        label="Shut down"
        isDisabled={shutdown.isPending}
        onPress={() => shutdown.mutate(device.id)}
      >
        <Power size={18} />
      </IconButton>
    </>
  );
};

const BootPrompt: FC<{ device: Device }> = ({ device }) => {
  const boot = useDeviceAction('boot');
  const shape = useScreenShape(device);

  // Booting draws the home screen's bones, which the screen's own loading carries on.
  if (boot.isPending)
    return (
      <DeviceShell shape={shape}>
        <ScreenBones>
          <DeviceMessage title={`Booting ${device.name}…`} />
        </ScreenBones>
      </DeviceShell>
    );

  return (
    <DeviceShell shape={shape}>
      <DeviceMessage
        icon={boot.error ? AlertCircle : Power}
        tone={boot.error ? 'danger' : undefined}
        title={boot.error ? `${device.name} didn't boot` : `${device.name} is off`}
        action={
          <Button
            className="button button-primary"
            onPress={() => boot.mutate(device.id, { onSuccess: (id) => chooseDevice(id) })}
          >
            {boot.error ? 'Try again' : 'Boot'}
          </Button>
        }
      >
        {boot.error ? errorText(boot.error) : device.version}
      </DeviceMessage>
    </DeviceShell>
  );
};

// An input that didn't reach the device says so in a toast. Every one it raised goes once later
// input gets there, or when the pane moves to another device or closes.
const inputReport = (device: Device) => {
  const shown = new Set<string>();

  const closeAll = () => {
    for (const key of shown) toast.close(key);

    shown.clear();
  };

  const report = (error: unknown) => {
    if (error === undefined) closeAll();
    else shown.add(toast.error(`Couldn't send that to ${device.name}`, { error }));
  };

  return { report, closeAll };
};

type Sender = { id?: string; send?: ReturnType<typeof createInputSender>; closeAll?: () => void };

const useSender = (device?: Device) => {
  const [sender, setSender] = useState<Sender>({});

  if (device && sender.id !== device.id) {
    const { report, closeAll } = inputReport(device);

    setSender({ id: device.id, send: createInputSender(device.id, report), closeAll });
  }

  // The toasts belong to the device the pane shows; they go with it.
  useEffect(() => sender.closeAll, [sender]);

  return sender.send ?? (() => {});
};

type BodyProps = {
  devices: UseQueryResult<DeviceList>;
  device?: Device;
  send: ToolsProps['send'];
};

const DeviceBody: FC<BodyProps> = ({ devices, device, send }) => {
  const shape = useScreenShape(device);
  const list = devices.data;

  if (!list && devices.error)
    return (
      <DeviceShell shape={shape}>
        <DeviceMessage
          icon={AlertCircle}
          tone="danger"
          title="Can't list devices"
          action={
            <Button className="button" onPress={() => void devices.refetch()}>
              Try again
            </Button>
          }
        >
          {errorText(devices.error)}
        </DeviceMessage>
      </DeviceShell>
    );

  if (!list)
    return (
      <DeviceShell shape={shape}>
        {/* Waits a beat like other skeletons, since the list is usually quick. */}
        <ScreenBones delay>
          <DeviceMessage title="Finding devices…" />
        </ScreenBones>
      </DeviceShell>
    );

  if (!device)
    return (
      <DeviceShell shape={shape} kind="empty">
        <DeviceMessage icon={Smartphone} title="No devices">
          {noDevices(list.tools)}
        </DeviceMessage>
      </DeviceShell>
    );

  if (!device.booted) return <BootPrompt key={device.id} device={device} />;

  return <DeviceScreen key={device.id} device={device} send={send} />;
};

/** A conversation's simulator or emulator, beside it like the browser pane. */
export const DevicePane: FC<{ ticketKey: string }> = ({ ticketKey }) => {
  const heading = useId();
  const devices = useQuery(devicesQuery);
  const remembered = useStore(devicePanels, (state) => state.device);
  const list = devices.data;
  const device = list && pick(list.devices, remembered);
  const send = useSender(device);

  return (
    <SidePane
      kind="device"
      ticketKey={ticketKey}
      className="device-pane"
      labelledBy={heading}
      resizeLabel="Resize device"
    >
      <header className="device-toolbar" data-vim-controls>
        <h2 id={heading} className="sr-only">
          Device
        </h2>
        {list && device && <DevicePicker devices={list.devices} selected={device} />}
        {!list && (
          <span className="device-picker" data-skeleton="">
            <Bone height={40} className="bone-field" />
          </span>
        )}
        <div className="device-tools">
          {device && <DeviceTools device={device} send={send} />}
          <IconButton label="Close device" onPress={() => closeDevice(ticketKey)}>
            <X size={18} />
          </IconButton>
        </div>
      </header>
      <div className="device-stage">
        <DeviceBody devices={devices} device={device} send={send} />
      </div>
    </SidePane>
  );
};
