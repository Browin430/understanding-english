import { ArrowUpRight } from 'lucide-react';
import mrbeastAvatar from './assets/channels/mrbeast.jpg';
import speakingAvatar from './assets/channels/youtube-speaking.jpg';
import newsAvatar from './assets/channels/authentic-english.jpg';

const channels = [
  { name: '野兽先生MrBeast', topic: '挑战与真人秀', avatar: mrbeastAvatar, id: '1027737427' },
  { name: 'Youtube口语精选', topic: '日常口语与地道表达', avatar: speakingAvatar, id: '454755309' },
  { name: '原汁原味学英语', topic: '英语新闻与时事', avatar: newsAvatar, id: '3546559182539063' },
];

export function RecommendedChannels() {
  return <section className="home-panel recommended-channels" aria-labelledby="recommended-heading">
    <header className="home-panel-heading"><h2 id="recommended-heading">推荐频道</h2></header>
    <ul>
      {channels.map((channel) => <li key={channel.id}>
        <a className="channel-card" href={`https://space.bilibili.com/${channel.id}`} target="_blank" rel="noopener noreferrer">
          <img src={channel.avatar} alt="" width={54} height={54} />
          <span className="home-row-copy"><strong>{channel.name}</strong><small>{channel.topic}</small></span>
          <ArrowUpRight className="channel-arrow" size={17} aria-hidden="true" />
        </a>
      </li>)}
    </ul>
  </section>;
}
