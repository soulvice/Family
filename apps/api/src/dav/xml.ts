import { XMLParser } from 'fast-xml-parser'

export const NS = {
  D: 'DAV:',
  C: 'urn:ietf:params:xml:ns:caldav',
  CR: 'urn:ietf:params:xml:ns:carddav',
  CS: 'http://calendarserver.org/ns/',
}

export function multistatus(responses: string[]): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:CR="urn:ietf:params:xml:ns:carddav" xmlns:CS="http://calendarserver.org/ns/">\n` +
    responses.join('\n') +
    `\n</D:multistatus>`
  )
}

export function davResponse(href: string, props: string, status = '200 OK'): string {
  return (
    `  <D:response>\n` +
    `    <D:href>${escapeXml(href)}</D:href>\n` +
    `    <D:propstat>\n` +
    `      <D:prop>\n` +
    props +
    `\n      </D:prop>\n` +
    `      <D:status>HTTP/1.1 ${status}</D:status>\n` +
    `    </D:propstat>\n` +
    `  </D:response>`
  )
}

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: true })

export function parseXml(xml: string) {
  return parser.parse(xml)
}
