import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import content from './legalContent.json'
import './LegalPage.css'

const titles = { terms: 'Terms of Service', privacy: 'Privacy Policy' }
const tags = { MetaText: 'p', SectionHeading: 'h2', SubHeading: 'h3', Paragraph: 'p' }

function documentBlocks(blocks) {
  const result = []
  for (const block of blocks) {
    if (block.type !== 'Bullet') result.push(block)
    else if (result.at(-1)?.type === 'list') result.at(-1).items.push(block.text)
    else result.push({ type: 'list', items: [block.text] })
  }
  return result
}

function LegalBlock({ block }) {
  if (block.type === 'list') return <ul>{block.items.map((text) => <li key={text}>{text}</li>)}</ul>
  if (block.type === 'LabelParagraph') return <p><strong>{block.text}</strong><br />{block.body}</p>
  const Tag = tags[block.type]
  return <Tag className={block.type === 'MetaText' ? 'legal-meta' : undefined}>{block.text}</Tag>
}

export function LegalPage({ type }) {
  const document = content[type]
  useEffect(() => { window.scrollTo(0, 0) }, [type])
  return (
    <div className="legal-page">
      <header className="legal-header">
        <Link to="/home" className="legal-brand">
          <img src="/assets/logo_icons/app_logo.png" alt="" />
          <span>SocialKNKT</span>
        </Link>
        <nav aria-label="Legal documents">
          {Object.entries(titles).map(([key, title]) => (
            <Link key={key} to={'/' + key} aria-current={key === type ? 'page' : undefined}>{title}</Link>
          ))}
        </nav>
      </header>
      <main className="legal-document">
        <h1>{document.title}</h1>
        {documentBlocks(document.blocks).map((block, index) => <LegalBlock key={index} block={block} />)}
      </main>
    </div>
  )
}
