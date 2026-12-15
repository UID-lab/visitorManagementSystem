import { useEffect, useState } from 'react';
import { CheckOutlined, IdcardOutlined, UserOutlined } from '@ant-design/icons';
import { api } from '../lib/api';

export function IdentityImage({ visitId, person = 0, kind, ring = false }: {
  visitId: string; person?: number; kind: 'face' | 'government-id'; ring?: boolean;
}) {
  const [image, setImage] = useState<{ key: string; url: string }>();
  const key = `${visitId}/identity/${person}/${kind}`;
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    void api.get<Blob>('/visits/' + key, {
      responseType: 'blob', signal: controller.signal, headers: { Accept: 'application/vnd.hatsoff.identity-link+json' },
    })
      .then(async ({ data }) => {
        if (data.type.includes('application/json')) {
          const link: { url: string } = JSON.parse(await data.text());
          if (!controller.signal.aborted) setImage({ key, url: link.url });
          return;
        }
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(data);
        setImage({ key, url });
      }).catch(() => undefined);
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [key]);
  const label = kind === 'face' ? 'Visitor face' : 'Government ID';
  return <span className={ring ? 'identity-ring' : 'identity-full-image'}>
    {image?.key === key ? <img src={image.url} alt={label} referrerPolicy="no-referrer" /> :
      <span aria-label={label + ' preview unavailable'} role="img">{kind === 'face' ? <UserOutlined /> : <IdcardOutlined />}</span>}
    {ring && kind === 'government-id' && image?.key === key && <span className="identity-ring-mark" title="ID image on file"><CheckOutlined aria-hidden="true" /></span>}
  </span>;
}

export function IdentityThumbnails({ visitId, count, showPlaceholder }: { visitId: string; count?: number; showPlaceholder?: boolean }) {
  return count ? <div className="identity-thumbnails">
    <IdentityImage visitId={visitId} kind="face" ring />
    <IdentityImage visitId={visitId} kind="government-id" ring />
  </div> : showPlaceholder ? <div className="identity-thumbnails"><span className="identity-ring" role="img" aria-label="No visitor photo"><UserOutlined /></span></div> : <span className="identity-no-images">No images</span>;
}
